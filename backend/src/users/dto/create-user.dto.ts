import {
    IsString,
    IsEmail,
    IsBoolean,
    MaxLength,
    IsOptional,
    IsNumber,
    IsArray,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { sanitizeInput } from '../../utils/sanitize';

export class CreateUserDto {
    @IsString({
        message: 'Họ tên phải là một chuỗi ký tự'
    })
    @MaxLength(100, {
        message: 'Họ tên phải có độ dài tối đa 100 ký tự'
    })
    @Transform(({ value }) => sanitizeInput(value))
    name: string;

    @IsString({
        message: 'Tên đăng nhập phải là một chuỗi ký tự'
    })
    @MaxLength(50, {
        message: 'Tên đăng nhập phải có độ dài tối đa 50 ký tự'
    })
    @Transform(({ value }) => sanitizeInput(value))
    username: string;

    @IsEmail({}, {
        message: 'Email không hợp lệ'
    })
    @IsOptional()
    @Transform(({ value }) => value ? sanitizeInput(value) : value)
    email?: string;

    @IsString({
        message: 'Mật khẩu phải là một chuỗi ký tự'
    })
    @IsOptional()
    @MaxLength(72, { message: 'Mật khẩu tối đa 72 ký tự' })
    password?: string;

    @IsBoolean()
    isActive: boolean;

    @IsArray()
    @IsNumber({}, { each: true })
    @IsOptional()
    roleIds?: number[];
}
