import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { NotificationsModule } from '../../notifications/notifications.module';
import { BillShareModule } from '../bill-share/bill-share.module';
import { GiftCardsModule } from '../gift-cards/gift-cards.module';
import { InventoryModule } from '../inventory/inventory.module';
import { MarketingModule } from '../marketing/marketing.module';
import { ReferralsModule } from '../referrals/referrals.module';
import { VerifactuModule } from '../verifactu/verifactu.module';
import { EscposKitchenPrinterAdapter } from './kitchen-print/escpos-kitchen-printer.adapter';
import { KitchenAutoPrintService } from './kitchen-print/kitchen-auto-print.service';
import { KITCHEN_PRINTER } from './kitchen-print/kitchen-printer.port';
import { KotPrintService } from './kot-print.service';
import { OrdersController } from './orders.controller';
import { OrdersDuesService } from './orders-dues.service';
import { OrdersService } from './orders.service';
import { ScheduledOrdersService } from './scheduled-orders.service';

@Module({
  imports: [
    GiftCardsModule,
    InventoryModule,
    AuditModule,
    NotificationsModule,
    MarketingModule,
    VerifactuModule,
    ReferralsModule,
    BillShareModule,
  ],
  controllers: [OrdersController],
  providers: [
    OrdersService,
    OrdersDuesService,
    KotPrintService,
    { provide: KITCHEN_PRINTER, useClass: EscposKitchenPrinterAdapter },
    KitchenAutoPrintService,
    ScheduledOrdersService,
    BranchAccessService,
  ],
  exports: [OrdersService, KotPrintService, KitchenAutoPrintService],
})
export class OrdersModule {}
