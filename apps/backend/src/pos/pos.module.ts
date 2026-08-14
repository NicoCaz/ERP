import { Module } from '@nestjs/common';
import { PosController } from './pos.controller';
import { PosService } from './pos.service';
import { CashSessionController } from './cash-session.controller';
import { CashSessionService } from './cash-session.service';
import { InventoryModule } from '../inventory/inventory.module';
import { ArcaModule } from '../arca/arca.module';

@Module({
  imports: [InventoryModule, ArcaModule],
  controllers: [PosController, CashSessionController],
  providers: [PosService, CashSessionService],
  exports: [CashSessionService],
})
export class PosModule {}
