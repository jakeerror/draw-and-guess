import { Module } from '@nestjs/common';
import { GameGateway } from './game/game.gateway';
import { RoomsService } from './game/rooms.service';

@Module({
  providers: [RoomsService, GameGateway],
})
export class AppModule {}
