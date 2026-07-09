import { existsSync } from 'fs';
import { join } from 'path';
import { Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { GameGateway } from './game/game.gateway';
import { RoomsService } from './game/rooms.service';

// Прод-режим одного порта: если клиент собран (client/dist), сервер раздаёт
// его сам — вся игра доступна на :3000, удобно для туннеля или VPS.
// В dev клиент собранным не бывает, и работает связка vite (:5173) + прокси.
const clientDist = join(__dirname, '..', '..', 'client', 'dist');

@Module({
  imports: existsSync(clientDist)
    ? [ServeStaticModule.forRoot({ rootPath: clientDist })]
    : [],
  providers: [RoomsService, GameGateway],
})
export class AppModule {}
