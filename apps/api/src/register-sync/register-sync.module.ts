import { Module } from '@nestjs/common';
import { RegisterSyncController } from './register-sync.controller.js';
import { RegisterSyncService } from './register-sync.service.js';

@Module({
  controllers: [RegisterSyncController],
  providers: [RegisterSyncService],
})
export class RegisterSyncModule {}
