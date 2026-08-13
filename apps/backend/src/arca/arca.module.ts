import { Module, Logger } from '@nestjs/common';
import { InvoiceController } from './invoice.controller';
import { InvoiceService } from './invoice.service';
import { ARCA_PORT } from './ports/arca.port';
import { ArcaFakeAdapter } from './adapters/arca-fake.adapter';
import { ArcaSoapAdapter } from './adapters/arca-soap.adapter';

const logger = new Logger('ArcaModule');

@Module({
  controllers: [InvoiceController],
  providers: [
    InvoiceService,
    {
      provide: ARCA_PORT,
      useFactory: () => {
        const certPath = process.env.ARCA_CERT_PATH;
        const keyPath = process.env.ARCA_KEY_PATH;

        if (certPath && keyPath) {
          logger.log('ARCA configurado con certificados reales (SOAP adapter)');
          return new ArcaSoapAdapter();
        }

        logger.warn('ARCA sin certificados — usando adapter fake (desarrollo)');
        return new ArcaFakeAdapter();
      },
    },
  ],
  exports: [InvoiceService, ARCA_PORT],
})
export class ArcaModule {}
