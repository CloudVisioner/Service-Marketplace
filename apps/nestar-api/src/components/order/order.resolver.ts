import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { OrderService } from './order.service';
import { Order, OrderInquiry, Orders } from '../../libs/dto/order/order';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthUser } from '../auth/decorators/authUser.decorator';
import { UserRole } from '../../libs/enums/user.enum';
import { ObjectId } from 'mongoose';
import { shapeIntoMongoObjectId } from '../../libs/config';

@Resolver()
export class OrderResolver {
	constructor(private readonly orderService: OrderService) {}

	/** Buyer: their organization's orders. Provider: their organization's orders. Admin: all. */
	@UseGuards(AuthGuard)
	@Query(() => Orders)
	public async getMyOrders(@Args('input') input: OrderInquiry, @AuthUser('_id') userId: ObjectId): Promise<Orders> {
		console.log('Query: getMyOrders');
		return await this.orderService.getMyOrders(userId, input);
	}

	@UseGuards(AuthGuard)
	@Query(() => Order)
	public async getOrder(@Args('orderId') orderId: string, @AuthUser('_id') userId: ObjectId): Promise<Order> {
		console.log('Query: getOrder');
		return await this.orderService.getOrder(userId, shapeIntoMongoObjectId(orderId));
	}

	@Roles(UserRole.PROVIDER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => Order)
	public async startOrder(@Args('orderId') orderId: string, @AuthUser('_id') userId: ObjectId): Promise<Order> {
		console.log('Mutation: startOrder');
		return await this.orderService.startOrder(shapeIntoMongoObjectId(orderId), userId);
	}

	@Roles(UserRole.PROVIDER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => Order)
	public async deliverOrder(@Args('orderId') orderId: string, @AuthUser('_id') userId: ObjectId): Promise<Order> {
		console.log('Mutation: deliverOrder');
		return await this.orderService.deliverOrder(shapeIntoMongoObjectId(orderId), userId);
	}

	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => Order)
	public async completeOrder(@Args('orderId') orderId: string, @AuthUser('_id') userId: ObjectId): Promise<Order> {
		console.log('Mutation: completeOrder');
		return await this.orderService.completeOrder(shapeIntoMongoObjectId(orderId), userId);
	}

	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => Order)
	public async cancelOrder(@Args('orderId') orderId: string, @AuthUser('_id') userId: ObjectId): Promise<Order> {
		console.log('Mutation: cancelOrder');
		return await this.orderService.cancelOrder(shapeIntoMongoObjectId(orderId), userId);
	}
}
