import { Module } from '@nestjs/common';
import { SalesmanService } from './salesmen.service';
import { SalesmanController } from './salesmen.controller';

@Module({ controllers: [SalesmanController], providers: [SalesmanService] })
export class SalesmanModule {}
