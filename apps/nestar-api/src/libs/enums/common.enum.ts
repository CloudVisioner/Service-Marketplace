import { registerEnumType } from "@nestjs/graphql";

export enum Message {
	SOMETHING_WENT_WRONG = 'Something went wrong!',
	NO_DATA_FOUND = 'No data found!',
	REQUEST_NOT_FOUND = 'Request not found, refresh the page',
	CREATE_FAILED = 'Create failed!',
	UPDATE_FAILED = 'Update failed!',
	REMOVE_FAILED = 'Remove failed!',
	UPLOAD_FAILED = 'Upload failed!',
	BAD_REQUEST = 'Bad Request!',

	USED_USER_NICK_OR_EMAIL = 'Already used user nick or email!',
	NO_USER_NICK = 'No user with that user nick!',
	BLOCKED_USER = 'You have been blocked!',
	WRONG_PASSWORD = 'Wrong password, try again!',
	NOT_AUTHENTICATED = 'You are not authenticated, please login first!',
	TOKEN_NOT_EXIST = 'Bearer Token is not provided!',
	ONLY_SPECIFIC_ROLES_ALLOWED = 'Allowed only for members with specific roles!',
	NOT_ALLOWED_REQUEST = 'Not allowed Request!',
	PROVIDE_ALLOWED_FORMAT = 'Please provide a real jpg, png or webp image!',
	IMAGE_SERVICE_NOT_CONFIGURED = 'Image storage is not set up correctly. Please contact support.',
	IMAGE_TOO_LARGE = 'Image is larger than 5 MB!',
	INVALID_UPLOAD_TARGET = 'Invalid upload target!',
	SELF_SUBSCRIPTION_DENIED = 'Self subscription is denied!',
}

export enum Direction {
	ASC = 1,
	DESC = -1,
}
registerEnumType(Direction, {
	name: 'Direction',
});
