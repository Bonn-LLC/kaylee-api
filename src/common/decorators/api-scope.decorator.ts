import { SetMetadata } from '@nestjs/common'

export const IS_PUBLIC_KEY = 'kaylee:isPublic'
export const IS_STAFF_KEY = 'kaylee:requireStaff'

/**
 * Đánh dấu API dành cho user/khách (website đặt lịch):
 * không yêu cầu đăng nhập admin.
 *
 * VD: @Public() @Get('services')
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true)

/**
 * Đánh dấu API dành cho admin (dashboard quản trị):
 * yêu cầu cookie session admin hợp lệ.
 * Đây cũng là mặc định của mọi endpoint — decorator này chỉ để
 * ghi rõ ý đồ, guard sẽ chặn khi thiếu @Public().
 *
 * VD: @Admin() @Get()
 */
export const Admin = () => SetMetadata('kaylee:requireAdmin', true)

/**
 * Đánh dấu API staff được phép gọi (nhận lịch, xem lịch của mình...).
 * Endpoint không có decorator này vẫn chỉ dành cho admin —
 * guard chặn staff mặc định, admin thì luôn đi qua được mọi endpoint.
 *
 * VD: @Staff() @Post(':id/claim')
 */
export const Staff = () => SetMetadata(IS_STAFF_KEY, true)
