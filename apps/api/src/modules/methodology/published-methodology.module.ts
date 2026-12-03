import { Module } from '@nestjs/common';

import { PUBLISHED_METHODOLOGY } from '../../core/agents/agent-context';
import { PublishedMethodologyReader } from './published-methodology.reader';

@Module({
  providers: [
    PublishedMethodologyReader,
    { provide: PUBLISHED_METHODOLOGY, useExisting: PublishedMethodologyReader },
  ],
  exports: [PublishedMethodologyReader, PUBLISHED_METHODOLOGY],
})
export class PublishedMethodologyModule {}
