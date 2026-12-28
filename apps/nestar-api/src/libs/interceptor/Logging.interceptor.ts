import { Injectable, NestInterceptor, ExecutionContext, CallHandler, Logger } from '@nestjs/common';
import { GqlContextType, GqlExecutionContext } from '@nestjs/graphql';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

/**
 * Logs which GraphQL operation ran and how long it took.
 * Never log the request body or the answer: they carry passwords and login tokens.
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
	private readonly logger: Logger = new Logger();

	public intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
		if (context.getType<GqlContextType>() !== 'graphql') return next.handle();

		const recordTime = Date.now();
		// Names from our own schema, never text the caller typed.
		const info = GqlExecutionContext.create(context).getInfo();
		const operation = `${info.parentType.name}.${info.fieldName}`;

		this.logger.log(operation, 'REQUEST');
		return next.handle().pipe(
			tap(() => this.logger.log(`${operation} - ${Date.now() - recordTime}ms`, 'RESPONSE')),
		);
	}
}
