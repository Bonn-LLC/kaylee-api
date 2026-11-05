import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { Admin } from '../common/decorators/api-scope.decorator'
import { UploadsService } from './uploads.service'

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp']

/**
 * @Admin — image uploads for the admin dashboard.
 * No @Public() decorator here: the global ApiScopeGuard keeps this admin-only.
 */
@Controller('api/uploads')
@Admin()
export class UploadsController {
  constructor(private uploadsService: UploadsService) {}

  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      // Hard cap slightly above the friendly 5 MB check below so the handler
      // can return a Vietnamese error message instead of multer's default 413.
      limits: { fileSize: 6 * 1024 * 1024 },
      fileFilter: (_req, file, callback) => {
        if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) {
          callback(
            new BadRequestException({ error: 'Chỉ chấp nhận ảnh JPG, PNG hoặc WebP.' }),
            false,
          )
          return
        }
        callback(null, true)
      },
    }),
  )
  async uploadImage(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException({ error: 'Vui lòng chọn ảnh.' })
    if (file.size > MAX_IMAGE_BYTES) {
      throw new BadRequestException({ error: 'Ảnh quá lớn (tối đa 5MB).' })
    }
    const url = await this.uploadsService.uploadImage(file)
    return { ok: true, url }
  }
}
