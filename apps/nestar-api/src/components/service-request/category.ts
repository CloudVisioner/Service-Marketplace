import { BadRequestException } from '@nestjs/common';
import { Category, getSubCategoriesForCategory } from '../../libs/enums/category.enum';

/** Only real category codes are saved, and the subcategory must belong to the category. */
export function assertValidCategory(category: string, subCategory?: string | null): void {
	if (!(Object.values(Category) as string[]).includes(category)) throw new BadRequestException('Please choose a category from the list.');
	if (subCategory && !(getSubCategoriesForCategory(category as Category) as string[]).includes(subCategory)) {
		throw new BadRequestException('This subcategory does not belong to the chosen category.');
	}
}
