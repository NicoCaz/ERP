import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { ClientModule } from '../client/client.module';
import { ArcaModule } from '../arca/arca.module';

import { OrderService } from './order.service';
import { OrderController } from './order.controller';
import { DeliveryRouteService } from './delivery-route.service';
import { DeliveryRouteController } from './delivery-route.controller';
import { DriverService } from './driver.service';
import { DriverController } from './driver.controller';
import { ExpenseService } from './expense.service';
import { ExpenseController } from './expense.controller';

@Module({
  imports: [InventoryModule, ClientModule, ArcaModule],
  controllers: [
    OrderController,
    DeliveryRouteController,
    DriverController,
    ExpenseController,
  ],
  providers: [
    OrderService,
    DeliveryRouteService,
    DriverService,
    ExpenseService,
  ],
})
export class SalesModule {}
