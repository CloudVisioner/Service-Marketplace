import { Module } from '@nestjs/common';
import { InjectConnection, MongooseModule } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { getMongoConfig } from '../../../nestar-api/src/database/mongo-config';

@Module({
	imports: [
		MongooseModule.forRootAsync({
			useFactory: () => ({
				uri: getMongoConfig().uri,
			}),
		}),
	],
	exports: [MongooseModule],
})
export class DatabaseModule {
	constructor(@InjectConnection() private readonly connection: Connection) {
		if (connection.readyState === 1) {
			const { mode, dbName } = getMongoConfig();
			console.log(`MongoDB is connected: database "${dbName}" (${mode})`);
		} else {
			console.log('DB is not connected!');
		}
	}
}
