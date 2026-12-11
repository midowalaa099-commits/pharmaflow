import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, Logger, Module, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { AuthUser, CurrentUser, RequirePermissions } from '../common/auth-user';
import { todayInTz } from '../common/dates';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsModule } from '../reports/reports.module';
import { ReportsService } from '../reports/reports.service';
import { allowedTools, findTool } from './ai.tools';
import { AnthropicProvider } from './providers/anthropic.provider';
import { LLM_PROVIDER, LlmProvider } from './providers/llm-provider';
import { z } from 'zod';

class ChatDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(2000) message: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() conversationId?: string;
}
class RunToolDto {
  @ApiPropertyOptional() @IsOptional() @IsObject() input?: Record<string, unknown>;
}

export interface ToolRun { tool: string; input: unknown; data?: unknown; error?: string }

const MAX_TOOL_ROUNDS = 6;
const MAX_TOOL_OUTPUT = 60_000;
export const NOT_CONFIGURED_MESSAGE = 'المساعد الذكي غير مُفعّل حاليًا. يمكنك استخدام "الرؤى السريعة" لعرض البيانات الفعلية مباشرة، أو اطلب من المسؤول ضبط ANTHROPIC_API_KEY على الخادم.';

const systemPrompt = (pharmacy: string, today: string, currency: string) => `أنت مساعد أعمال لصيدلية "${pharmacy}" داخل نظام PharmaFlow. تاريخ اليوم ${today}. العملة ${currency}.
مهمتك تحليل بيانات المبيعات والمخزون والصلاحية والمشتريات ومساعدة صاحب الصيدلية في القرارات التجارية.

قواعد إلزامية:
- استخدم الأدوات المتاحة للحصول على أي رقم أو سعر أو كمية. لا تخترع أي بيانات أو أسعار أو توفر منتجات.
- إذا لم تُرجع الأدوات بيانات كافية، قل ذلك صراحة.
- افصل بوضوح بين "البيانات الفعلية" (من الأدوات) و"التحليل والاقتراحات" (تفسيرك).
- أنت للقراءة فقط: لا يمكنك تعديل المخزون أو إنشاء مبيعات أو مشتريات. اقتراحات إعادة الطلب للنظر فقط، والقرار للمستخدم.
- لا تقدم أي نصيحة طبية: لا تشخيص، لا وصف أدوية، لا جرعات، لا بدائل علاجية، ولا قرارات تتعلق بسلامة الدواء. وجّه هذه الأسئلة إلى الصيدلي المختص.
- أجب باللغة العربية بإيجاز وبتنسيق واضح (عناوين قصيرة ونقاط). استخدم لغة السؤال إذا كتب المستخدم بالإنجليزية.`;

@Injectable()
export class AiService {
  private log = new Logger('AI');
  constructor(private prisma: PrismaService, private reports: ReportsService, @Inject(LLM_PROVIDER) private llm: LlmProvider) {}

  status() {
    return { configured: this.llm.isConfigured(), provider: this.llm.name };
  }

  tools(u: AuthUser) {
    return allowedTools(u).map((t) => ({ name: t.name, description: t.description, inputSchema: z.toJSONSchema(t.input) }));
  }

  /** Permission check + input validation + output validation, for every tool call (AI or direct). */
  async executeTool(u: AuthUser, name: string, rawInput: unknown): Promise<ToolRun> {
    const tool = findTool(name);
    if (!tool) throw new NotFoundException(`Unknown tool ${name}`);
    if (!tool.permissions.every((p) => u.permissions.includes(p))) throw new ForbiddenException(`Not allowed to use ${name}`);
    const parsed = tool.input.safeParse(rawInput ?? {});
    if (!parsed.success) throw new BadRequestException(`Invalid input for ${name}: ${parsed.error.issues.map((i) => i.message).join(', ')}`);
    const data = JSON.parse(JSON.stringify(await tool.run({ user: u, prisma: this.prisma, reports: this.reports }, parsed.data)));
    if (JSON.stringify(data).length > MAX_TOOL_OUTPUT) throw new BadRequestException(`Result of ${name} is too large; narrow the date range`);
    return { tool: name, input: parsed.data, data };
  }

  async chat(u: AuthUser, dto: ChatDto) {
    let conv = dto.conversationId
      ? await this.prisma.aIConversation.findFirst({ where: { id: dto.conversationId, userId: u.id, pharmacyId: u.pharmacyId }, include: { messages: { orderBy: { createdAt: 'asc' } } } })
      : null;
    if (dto.conversationId && !conv) throw new NotFoundException('Conversation not found');
    if (!this.llm.isConfigured()) return { configured: false, conversationId: conv?.id ?? null, answer: NOT_CONFIGURED_MESSAGE, toolRuns: [] };

    if (!conv) conv = await this.prisma.aIConversation.create({ data: { pharmacyId: u.pharmacyId, userId: u.id, title: dto.message.slice(0, 80) }, include: { messages: true } });
    const ph = await this.prisma.pharmacy.findUniqueOrThrow({ where: { id: u.pharmacyId } });
    // Earlier turns are replayed as plain text; their tool data stays in the DB.
    const history: unknown[] = conv.messages.slice(-20).map((m) => (m.role === 'USER' ? this.llm.userMessage(m.content) : { role: 'assistant', content: m.content }));
    history.push(this.llm.userMessage(dto.message));
    await this.prisma.aIMessage.create({ data: { conversationId: conv.id, role: 'USER', content: dto.message } });

    const tools = allowedTools(u).map((t) => ({ name: t.name, description: t.description, inputSchema: z.toJSONSchema(t.input) as Record<string, unknown> }));
    const toolRuns: ToolRun[] = [];
    let answer = '';
    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const turn = await this.llm.turn(systemPrompt(ph.name, todayInTz(ph.timezone), ph.currency), history, tools);
        history.push(turn.assistantMessage);
        answer = turn.text;
        if (turn.done || !turn.toolCalls.length) break;
        const results = await Promise.all(turn.toolCalls.map(async (call) => {
          try {
            const run = await this.executeTool(u, call.name, call.input);
            toolRuns.push(run);
            return { id: call.id, content: JSON.stringify(run.data) };
          } catch (e) {
            const error = e instanceof Error ? e.message : 'Tool failed';
            toolRuns.push({ tool: call.name, input: call.input, error });
            return { id: call.id, content: error, isError: true };
          }
        }));
        history.push(this.llm.toolResults(results));
      }
    } catch (e) {
      this.log.error(e instanceof Error ? e.message : e);
      answer = 'تعذر الاتصال بمزود الذكاء الاصطناعي حاليًا. البيانات الفعلية متاحة في التقارير والرؤى السريعة.';
    }
    if (!answer) answer = 'لم أتمكن من إكمال الإجابة. جرّب سؤالًا أكثر تحديدًا.';
    await this.prisma.aIMessage.create({ data: { conversationId: conv.id, role: 'ASSISTANT', content: answer, toolData: toolRuns as unknown as Prisma.InputJsonValue } });
    await this.prisma.aIConversation.update({ where: { id: conv.id }, data: { updatedAt: new Date() } });
    return { configured: true, conversationId: conv.id, answer, toolRuns };
  }

  conversations(u: AuthUser) {
    return this.prisma.aIConversation.findMany({ where: { userId: u.id, pharmacyId: u.pharmacyId }, orderBy: { updatedAt: 'desc' }, take: 30, select: { id: true, title: true, updatedAt: true } });
  }

  async conversation(u: AuthUser, id: string) {
    const c = await this.prisma.aIConversation.findFirst({ where: { id, userId: u.id, pharmacyId: u.pharmacyId }, include: { messages: { orderBy: { createdAt: 'asc' } } } });
    if (!c) throw new NotFoundException('Conversation not found');
    return c;
  }
}

@ApiTags('ai')
@ApiBearerAuth()
@Controller('ai')
@RequirePermissions('ai.use')
class AiController {
  constructor(private ai: AiService) {}
  @Get('status') status() { return this.ai.status(); }
  @Get('tools') tools(@CurrentUser() u: AuthUser) { return this.ai.tools(u); }
  @Post('tools/:name') @HttpCode(200) run(@CurrentUser() u: AuthUser, @Param('name') name: string, @Body() dto: RunToolDto) { return this.ai.executeTool(u, name, dto.input); }
  @Post('chat') @HttpCode(200) chat(@CurrentUser() u: AuthUser, @Body() dto: ChatDto) { return this.ai.chat(u, dto); }
  @Get('conversations') list(@CurrentUser() u: AuthUser) { return this.ai.conversations(u); }
  @Get('conversations/:id') get(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.ai.conversation(u, id); }
}

@Module({ imports: [ReportsModule], controllers: [AiController], providers: [AiService, { provide: LLM_PROVIDER, useClass: AnthropicProvider }], exports: [AiService] })
export class AiModule {}
