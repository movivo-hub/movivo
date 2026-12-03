import { Module } from '@nestjs/common';

import { ExerciseCatalogProvider } from './exercises/exercise-catalog-provider.service';
import { FoodCatalogService } from './foods/food-catalog.service';

@Module({
  providers: [ExerciseCatalogProvider, FoodCatalogService],
  exports: [ExerciseCatalogProvider, FoodCatalogService],
})
export class CatalogModule {}
