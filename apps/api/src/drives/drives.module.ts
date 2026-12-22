import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DrivesController } from './drives.controller.js';
import { DrivesService } from './drives.service.js';
import { PdfStorageService } from './pdf-storage.service.js';

@Module({
  imports: [AuthModule],
  controllers: [DrivesController],
  providers: [DrivesService, PdfStorageService],
  exports: [DrivesService, PdfStorageService],
})
export class DrivesModule {}
