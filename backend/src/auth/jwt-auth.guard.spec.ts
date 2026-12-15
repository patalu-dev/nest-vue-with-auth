import { UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const guard = new JwtAuthGuard();

  it('trả user khi xác thực hợp lệ', () => {
    const user = { id: 1, username: 'alice' };
    expect(guard.handleRequest(null, user, null)).toBe(user);
  });

  it('ném lại lỗi gốc nếu có', () => {
    const error = new Error('boom');
    expect(() => guard.handleRequest(error, null, null)).toThrow(error);
  });

  it('ném Unauthorized khi không có user', () => {
    expect(() => guard.handleRequest(null, null, {})).toThrow(
      UnauthorizedException,
    );
  });
});
