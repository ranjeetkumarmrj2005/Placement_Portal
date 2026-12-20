import { Module } from '@nestjs/common';
import { AccessController } from './access.controller.js';
import { AccessGuard } from './access.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthorizationService } from './authorization.service.js';
import { SessionService } from './session.service.js';

@Module({
  controllers: [AuthController, AccessController],
  providers: [SessionService, AuthorizationService, AccessGuard],
  exports: [SessionService, AuthorizationService, AccessGuard],
})
export class AuthModule {}
