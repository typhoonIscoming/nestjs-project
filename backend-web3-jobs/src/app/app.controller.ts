import { Controller, Get, Inject } from '@nestjs/common';
import { AppService } from './app.service';

@Controller('api')
export class AppController {
	constructor(@Inject(AppService) private readonly appService: AppService) {}

	@Get()
	getHello(): string {
		console.log('getHello called');
		return this.appService.getHello();
	}
}
