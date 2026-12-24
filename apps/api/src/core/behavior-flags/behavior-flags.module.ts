import { Global, Module } from '@nestjs/common';

import { BehaviorFlagsReader } from './behavior-flags.reader';

@Global()
@Module({
  providers: [BehaviorFlagsReader],
  exports: [BehaviorFlagsReader],
})
export class BehaviorFlagsModule {}
