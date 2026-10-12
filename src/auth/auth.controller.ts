import {
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { AuthService, SESSION_COOKIE, SESSION_TTL_MS } from "./auth.service";
import { Public, Staff } from "../common/decorators/api-scope.decorator";
import type { AdminRequest } from "../common/guards/api-scope.guard";

function cookieOptions() {
  return {
    httpOnly: true,
    path: "/",
    maxAge: SESSION_TTL_MS,
    // API và dashboard luôn cùng site (không cross-domain) — cookie chỉ cần SameSite=Lax
    sameSite: "lax" as const,
  };
}

@Controller("api")
export class AuthController {
  constructor(private authService: AuthService) {}

  /**
   * @Public — trang login dùng chung: thử bảng Admin trước, không khớp thì thử Staff.
   * Cookie giữ nguyên tên `kaylee_admin_session`, token mang theo role.
   */
  @Public()
  // @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } }) // chống brute-force: 5 lần / 15 phút / IP
  @Post("login")
  @HttpCode(200)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const username = typeof body.username === "string" ? body.username : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!username || !password) {
      throw new UnauthorizedException({
        error: "Vui lòng nhập tên đăng nhập và mật khẩu.",
      });
    }
    const admin = await this.authService.validateAdmin(username, password);
    if (admin) {
      res.cookie(
        SESSION_COOKIE,
        this.authService.signSessionToken("admin", admin.username),
        cookieOptions(),
      );
      return { ok: true, role: "admin" };
    }
    const staff = await this.authService.validateStaff(username, password);
    if (staff) {
      res.cookie(
        SESSION_COOKIE,
        this.authService.signSessionToken("staff", staff.username),
        cookieOptions(),
      );
      return { ok: true, role: "staff" };
    }
    throw new UnauthorizedException({
      error: "Tên đăng nhập hoặc mật khẩu không đúng.",
    });
  }

  /** @Public — xóa cookie session */
  @Public()
  @Post("logout")
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  }

  /**
   * API kiểm tra session (mặc định admin, staff được phép qua @Staff):
   * frontend server (Next.js) dùng để xác định role trước khi render trang.
   */
  @Staff()
  @Get("auth/me")
  async me(@Req() req: AdminRequest) {
    const session = req.session!;
    if (session.role === "staff") {
      const staff = await this.authService.getStaffProfile(session.username);
      if (!staff || !staff.isActive) {
        throw new UnauthorizedException({
          error: "Tài khoản đã bị khóa. Vui lòng liên hệ admin.",
        });
      }
      return {
        id: staff.id,
        username: session.username,
        role: "staff",
        name: staff.name,
        photoUrl: staff.photoUrl,
      };
    }
    return { username: session.username, role: "admin" };
  }
}
