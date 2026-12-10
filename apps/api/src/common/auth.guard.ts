import {
  CanActivate,
  ForbiddenException,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";

export interface AuthUser {
  id: string;
  email: string;
  /** Refresh-token family of this sign-in, so "this device" can be told apart in the sessions list. */
  fam?: string;
}

/** The shared portfolio demo account. */
export const DEMO_EMAIL = "demo@taskflow.dev";
export const isDemo = (u: { email: string }) => u.email === DEMO_EMAIL;

const IS_PUBLIC = "isPublic";
const NO_DEMO = "noDemo";
/** Marks a route as reachable without an access token. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/**
 * Blocks the shared demo account: anyone on the internet can sign in as it, so it can't
 * change its credentials, delete things for other visitors or remove people.
 */
export const NoDemo = () => SetMetadata(NO_DEMO, true);

/** Injects the authenticated user into a handler parameter. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});

/** Global guard: every route needs a valid Bearer access token unless marked @Public(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw new UnauthorizedException();
    try {
      const payload = this.jwt.verify<{ sub: string; email: string; fam?: string }>(header.slice(7), {
        secret: process.env.JWT_ACCESS_SECRET,
      });
      req.user = { id: payload.sub, email: payload.email, fam: payload.fam } satisfies AuthUser;
    } catch {
      throw new UnauthorizedException("Access token expired or invalid");
    }
    const noDemo = this.reflector.getAllAndOverride<boolean>(NO_DEMO, [ctx.getHandler(), ctx.getClass()]);
    if (noDemo && isDemo(req.user)) throw new ForbiddenException("Not available in the shared demo. Create your own account to try this.");
    return true;
  }
}
