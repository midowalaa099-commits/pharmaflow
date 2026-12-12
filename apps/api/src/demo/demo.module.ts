import { CanActivate, Controller, ExecutionContext, ForbiddenException, Get, Injectable, Module, NotFoundException, Req, SetMetadata } from '@nestjs/common';
import { ModuleRef, Reflector } from '@nestjs/core';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { timingSafeEqual } from 'crypto';
import { Public } from '../common/auth-user';
import { config } from '../config';
import { resetDemo } from './demo-seed';

const DEMO_LOCKED = 'demoLocked';
/** Blocked on the public demo: actions that would lock other visitors out (passwords, employees, roles). */
export const DemoLocked = () => SetMetadata(DEMO_LOCKED, true);

@Injectable()
export class DemoGuard implements CanActivate {
  constructor(private reflector: Reflector) {}
  canActivate(ctx: ExecutionContext) {
    if (!config().DEMO_MODE) return true;
    if (this.reflector.getAllAndOverride<boolean>(DEMO_LOCKED, [ctx.getHandler(), ctx.getClass()])) {
      throw new ForbiddenException('Disabled on the public demo');
    }
    return true;
  }
}

@ApiExcludeController()
@Controller('demo')
class DemoController {
  constructor(private moduleRef: ModuleRef) {}

  /** Called daily by Vercel Cron, which sends `Authorization: Bearer $CRON_SECRET`. */
  @Public() @SkipThrottle()
  @Get('reset')
  async reset(@Req() req: Request) {
    const { DEMO_MODE, CRON_SECRET } = config();
    if (!DEMO_MODE || !CRON_SECRET) throw new NotFoundException();
    const given = Buffer.from(req.headers.authorization ?? '');
    const expected = Buffer.from(`Bearer ${CRON_SECRET}`);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new NotFoundException();
    await resetDemo((t) => this.moduleRef.get(t, { strict: false }));
    return { reset: true };
  }
}

@Module({ controllers: [DemoController] })
export class DemoModule {}
