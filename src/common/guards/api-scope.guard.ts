import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { AuthService, SESSION_COOKIE } from '../../auth/auth.service'
import type { SessionInfo } from '../../auth/auth.service'
import { IS_PUBLIC_KEY, IS_STAFF_KEY } from '../decorators/api-scope.decorator'

export type AdminRequest = Request & {
  admin?: { username: string }
  staff?: { username: string }
  session?: SessionInfo
}

/**
 * Guard toàn cục: mọi endpoint mặc định yêu cầu admin,
 * chỉ bỏ qua khi có decorator @Public().
 * Endpoint đánh dấu @Staff() thì staff cũng gọi được (admin vẫn vào được hết).
 *
 * Session (admin hoặc staff) đọc từ cookie `kaylee_admin_session`
 * (HMAC-SHA256 + AUTH_SECRET, TTL 7 ngày): token dạng role.username.expires.signature.
 *
 * Trên route @Public() guard vẫn parse cookie best-effort để gắn session vào
 * request — POST /api/bookings dựa vào đó nhận diện admin/staff đang đăng nhập
 * để tạo lịch tại quầy (WALKIN) thay vì lịch khách online.
 */
@Injectable()
export class ApiScopeGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private authService: AuthService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    const staffAllowed = this.reflector.getAllAndOverride<boolean>(IS_STAFF_KEY, [
      context.getHandler(),
      context.getClass(),
    ])

    const req = context.switchToHttp().getRequest<AdminRequest>()
    const token = req.cookies?.[SESSION_COOKIE]
    const session = typeof token === 'string' ? this.authService.verifySessionToken(token) : null
    if (session) {
      req.session = session
      if (session.role === 'admin') req.admin = { username: session.username }
      else req.staff = { username: session.username }
    }

    if (isPublic) return true

    if (!session) {
      throw new UnauthorizedException({
        error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      })
    }
    if (session.role === 'staff' && !staffAllowed) {
      throw new ForbiddenException({ error: 'Tài khoản staff không có quyền truy cập.' })
    }
    return true
  }
}
