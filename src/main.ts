import 'dotenv/config'
import { NestFactory } from '@nestjs/core'
import cookieParser from 'cookie-parser'
import { AppModule } from './app.module'

async function bootstrap() {
  const app = await NestFactory.create(AppModule)

  app.use(cookieParser())

  const frontendUrls = (process.env.FRONTEND_URLS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  app.enableCors({
    origin: frontendUrls.length > 0 ? frontendUrls : true,
    credentials: true,
  })

  const port = Number(process.env.PORT) || 3001
  await app.listen(port)
  console.log(`Kaylee API đang chạy tại http://localhost:${port}`)
}
bootstrap()
