import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { loadAuthUser } from '../common/guards';
import { config } from '../config';
import { PrismaService } from '../prisma/prisma.service';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
// Used to equalise timing when the email does not exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export const hashPassword = (p: string) => bcrypt.hash(p, 12);

interface ClientInfo { ip?: string; userAgent?: string }

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private audit: AuditService,
  ) {}

  async login(email: string, password: string, client: ClientInfo) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok || !user.isActive) throw new UnauthorizedException('Invalid email or password');
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log({ pharmacyId: user.pharmacyId, userId: user.id, action: 'auth.login', entityType: 'User', entityId: user.id, ip: client.ip });
    return this.issue(user.id, randomUUID(), client);
  }

  /** Rotates the refresh token. Reuse of a revoked token revokes the whole token family. */
  async refresh(rawToken: string | undefined, client: ClientInfo) {
    if (!rawToken) throw new UnauthorizedException();
    const token = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(rawToken) } });
    if (!token) throw new UnauthorizedException();
    if (token.revokedAt) {
      await this.prisma.refreshToken.updateMany({ where: { familyId: token.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException('Refresh token reuse detected');
    }
    if (token.expiresAt < new Date()) throw new UnauthorizedException();
    // Conditional update makes concurrent refreshes with the same token safe: only one wins.
    const { count } = await this.prisma.refreshToken.updateMany({ where: { id: token.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (count !== 1) throw new UnauthorizedException();
    return this.issue(token.userId, token.familyId, client);
  }

  async logout(rawToken: string | undefined) {
    if (!rawToken) return;
    await this.prisma.refreshToken.updateMany({ where: { tokenHash: sha256(rawToken), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async changePassword(userId: string, current: string, next: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await bcrypt.compare(current, user.passwordHash))) throw new BadRequestException('Current password is incorrect');
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next) } }),
      this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({ pharmacyId: user.pharmacyId, userId, action: 'auth.password_changed', entityType: 'User', entityId: userId });
  }

  async profile(userId: string) {
    const auth = await loadAuthUser(this.prisma, userId);
    if (!auth) throw new UnauthorizedException();
    const pharmacy = await this.prisma.pharmacy.findUniqueOrThrow({
      where: { id: auth.pharmacyId },
      select: { id: true, name: true, nameEn: true, currency: true, timezone: true, maxDiscountPercent: true },
    });
    return { ...auth, pharmacy };
  }

  private async issue(userId: string, familyId: string, client: ClientInfo) {
    const user = await this.profile(userId);
    const accessToken = await this.jwt.signAsync({ sub: userId, pid: user.pharmacyId, typ: 'access' });
    const refreshToken = randomBytes(48).toString('base64url');
    const ttlDays = config().REFRESH_TOKEN_TTL_DAYS;
    await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + ttlDays * 86400_000),
        ip: client.ip,
        userAgent: client.userAgent?.slice(0, 255),
      },
    });
    return { accessToken, refreshToken, refreshTtlDays: ttlDays, user };
  }
}
