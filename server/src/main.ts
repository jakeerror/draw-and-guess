import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: true });
  const port = Number(process.env.PORT) || 3000;
  await app.listen(port);
  console.log(`Draw & Guess server: http://localhost:${port}`);
}

void bootstrap();
