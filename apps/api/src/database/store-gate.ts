import { HttpStatus, Injectable } from '@nestjs/common';

import { domainProblem } from '../common/http';

@Injectable()
export class StoreGate {
  opening = false;
  maintenance = false;
  consult = false;
}

@Injectable()
export class SyncClock {
  private task: (() => Promise<void>) | null = null;

  bind(task: () => Promise<void>): void {
    this.task = task;
  }

  run(): Promise<void> {
    return this.task ? this.task() : Promise.resolve();
  }
}

export function assertStoreReady(gate: StoreGate): void {
  if (gate.maintenance) {
    throw domainProblem('STORE_MAINTENANCE', 'Sistema em manutenção.', HttpStatus.SERVICE_UNAVAILABLE);
  }
  if (gate.consult) {
    throw domainProblem('STORE_CONSULT', 'Esta instalação está somente para consulta.', HttpStatus.CONFLICT);
  }
  if (gate.opening) {
    throw domainProblem(
      'STORE_OPENING',
      'A loja ainda está atualizando os dados da nuvem.',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
