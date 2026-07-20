import { Module } from '@nestjs/common';
import { ClientService } from './client.service';
import { LedgerService } from './ledger.service';
import { ClientController } from './client.controller';

@Module({
  controllers: [ClientController],
  providers: [ClientService, LedgerService],
  exports: [ClientService, LedgerService],
})
export class ClientModule {}
