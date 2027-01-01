import { Module } from '@nestjs/common';
import { UdharService } from './udhar.service';
import { UdharController } from './udhar.controller';

@Module({ controllers: [UdharController], providers: [UdharService] })
export class UdharModule {}
