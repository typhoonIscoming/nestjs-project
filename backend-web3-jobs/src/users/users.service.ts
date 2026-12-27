import {
	BadRequestException,
	ConflictException,
	Inject,
	Injectable,
	Optional,
	ServiceUnavailableException,
} from '@nestjs/common';
import { randomBytes, scrypt as nodeScrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { DataSource } from 'typeorm';
import { User } from '../types';
import { AppDataService } from '../common/app-data.service';
type Body = Record<string, any>;
const scrypt = promisify(nodeScrypt);

@Injectable()
export class UsersService {
	constructor(
		@Inject(AppDataService) private readonly data: AppDataService,
		@Optional() private readonly dataSource?: DataSource
	) {}

	me(user: User) {
		return this.data.publicUser(user);
	}

	async listSwapUsers() {
		if (!this.dataSource) {
			throw new ServiceUnavailableException('数据库连接未初始化');
		}
		return this.dataSource.query('SELECT `name`, `age` FROM `swap`.`user`');
	}

	async addUser(body: Record<string, unknown>) {
		if (!this.dataSource) {
			throw new ServiceUnavailableException('数据库连接未初始化');
		}
		const name = String(body.name ?? '').trim();
		const age = Number(body.age);
		const password = typeof body.password === 'string' ? body.password : '';
		const idCard = String(body.idCard ?? body.idcard ?? '').trim();

		if (!name) {
			throw new BadRequestException('name 不能为空');
		}
		if (!Number.isInteger(age) || age < 0 || age > 150) {
			throw new BadRequestException('age 必须是 0-150 的整数');
		}
		if (!password) {
			throw new BadRequestException('password 不能为空');
		}
		if (!idCard) {
			throw new BadRequestException('idCard 不能为空');
		}

		const existed = await this.dataSource.query(
			'SELECT `id` FROM `swap`.`user` WHERE `name` = ? AND `id_card` = ? LIMIT 1',
			[name, idCard]
		);
		if (Array.isArray(existed) && existed.length > 0) {
			throw new ConflictException('已经存在用户');
		}

		const salt = randomBytes(16).toString('hex');
		const derived = (await scrypt(password, salt, 64)) as Buffer;
		const passwordHash = `scrypt$${salt}$${derived.toString('hex')}`;

		const result = await this.dataSource.query(
			'INSERT INTO `swap`.`user` (`name`, `age`, `password`, `id_card`) VALUES (?, ?, ?, ?)',
			[name, age, passwordHash, idCard]
		);
		return { id: result?.insertId ?? null, name, age };
	}

	listFavorites(user: User) {
		const ids = this.data.favorites.get(user.id) ?? new Set<number>();
		const list = this.data.jobs
			.filter((j) => ids.has(j.id) && this.data.isLive(j))
			.map((j) => this.data.jobView(j));
		return { list, total: list.length, ids: [...ids] };
	}

	listApplications(user: User) {
		const list = this.data.applications
			.filter((a) => a.userId === user.id)
			.sort((a, b) => +new Date(b.appliedAt) - +new Date(a.appliedAt))
			.map((a) => ({
				...a,
				job: this.data.jobView(this.data.jobs.find((j) => j.id === a.jobId)!),
			}));
		return { list, total: list.length };
	}

	updateProfile(user: User, body: Body) {
		if (body.name !== undefined) {
			const name = String(body.name).trim();
			if (!name) throw new BadRequestException('姓名不能为空');
			user.name = name;
		}
		if (body.location !== undefined) user.location = String(body.location).slice(0, 80);
		if (body.headline !== undefined) user.headline = String(body.headline).slice(0, 120);
		if (Array.isArray(body.skills))
			user.skills = body.skills
				.map((s: unknown) => String(s).trim())
				.filter(Boolean)
				.slice(0, 20);
		if (body.resumeName !== undefined) {
			const resumeName = String(body.resumeName).trim();
			if (resumeName && !/\.(pdf|docx?)$/i.test(resumeName))
				throw new BadRequestException('简历仅支持 PDF / DOC / DOCX');
			user.resumeName = resumeName || undefined;
		}
		return this.data.publicUser(user);
	}

	listNotifications(user: User) {
		const list = this.data.notifications
			.filter((n) => n.userId === user.id)
			.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
		return {
			list,
			total: list.length,
			unread: list.filter((n) => !n.read).length,
		};
	}

	markNotificationsRead(user: User) {
		this.data.notifications.filter((n) => n.userId === user.id).forEach((n) => (n.read = true));
		return { message: '已全部标记为已读' };
	}
}
