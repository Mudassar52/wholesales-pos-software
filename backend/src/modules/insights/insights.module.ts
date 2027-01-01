import { AccountingModule } from '../accounting/accounting.module';
import { Module } from '@nestjs/common';
import { InsightsService } from './insights.service';
import { InsightsController } from './insights.controller';

@Module({ imports: [AccountingModule], controllers: [InsightsController], providers: [InsightsService] })
export class InsightsModule {}
