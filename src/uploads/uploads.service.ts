import { HttpException, HttpStatus, Injectable } from '@nestjs/common'
import { v2 as cloudinary } from 'cloudinary'

const CLOUDINARY_FOLDER = 'kaylee/services'

@Injectable()
export class UploadsService {
  /** @Admin — upload a service image to Cloudinary, returns the CDN URL */
  async uploadImage(file: Express.Multer.File): Promise<string> {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME
    const apiKey = process.env.CLOUDINARY_API_KEY
    const apiSecret = process.env.CLOUDINARY_API_SECRET
    if (!cloudName || !apiKey || !apiSecret) {
      throw new HttpException(
        {
          error:
            'Máy chủ chưa cấu hình Cloudinary. Vui lòng điền CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET vào file .env rồi khởi động lại API.',
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      )
    }
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret })

    return new Promise<string>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: CLOUDINARY_FOLDER, resource_type: 'image' },
        (error, result) => {
          if (error || !result) {
            reject(
              new HttpException(
                { error: 'Không thể tải ảnh lên. Vui lòng thử lại.' },
                HttpStatus.INTERNAL_SERVER_ERROR,
              ),
            )
            return
          }
          resolve(result.secure_url)
        },
      )
      stream.end(file.buffer)
    })
  }
}
