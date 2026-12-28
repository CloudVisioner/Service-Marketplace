/** Root module: GraphQL, database and feature modules. */
import { errorCode } from './libs/error-codes';
import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver } from '@nestjs/apollo';
import { AppResolver } from './app.resolver';
import { ComponentsModule } from './components/components.module';
import { DatabaseModule } from './database/database.module';
import { T } from './libs/types/common';
import { SocketModule } from './socket/socket.module';
import { getGraphqlExposure } from './libs/security';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { DemoGuardInterceptor } from './demo/demo-guard.interceptor';
import { SandboxInterceptor } from './demo/sandbox.interceptor';
import { demoSuffixPlugin } from './demo/demo-suffix';
import { AuthModule } from './components/auth/auth.module';

@Module({
	imports: [
		ConfigModule.forRoot({
			isGlobal: true,
			envFilePath: ['.env', 'apps/nestar-api/.env'],
		}),
		GraphQLModule.forRoot({
			driver: ApolloDriver,
			...getGraphqlExposure(), // playground + introspection: off in production
			uploads: false, // for receiving images, multipart/form-data is ON.
			autoSchemaFile: true,
			plugins: [demoSuffixPlugin], // a demo company's hidden code never reaches the visitor
			csrfPrevention: false, // Required for multipart/form-data file uploads via graphql-upload
			formatError: (error: T) => {
				const graphQLFormattedError = {
					code: error?.extensions.code,
					message:
						error?.extensions?.exception?.response?.message || error?.extensions?.response?.message || error?.message,
				};
				const extensions = errorCode(graphQLFormattedError.message);
				// Never log the message: GraphQL puts the values that were sent into it, passwords included.
				console.log('GRAPHQL GLOBAL ERR:', { code: graphQLFormattedError.code, errorCode: extensions.errorCode, path: error?.path });
				return { ...graphQLFormattedError, extensions };
			},
		}),
		ComponentsModule,
		DatabaseModule,
		SocketModule,
		AuthModule,
	],
	controllers: [AppController],
	providers: [
		AppService,
		AppResolver,
		{ provide: APP_INTERCEPTOR, useClass: DemoGuardInterceptor },
		{ provide: APP_INTERCEPTOR, useClass: SandboxInterceptor },
	],
})
export class AppModule {}
