import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { StoreGate, SyncClock } from './store-gate';

@Global()
@Module({
  providers: [DatabaseService, StoreGate, SyncClock],
  exports: [DatabaseService, StoreGate, SyncClock],
})
export class DatabaseModule {}
