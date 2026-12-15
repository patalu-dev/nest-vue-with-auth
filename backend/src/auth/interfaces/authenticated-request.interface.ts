import type { Request } from 'express';

/** Payload ký trong access/refresh token. */
export interface JwtPayload {
  sub: number;
  username: string;
  roles: number[];
  tv?: number;
}

/** Payload sau khi verify/decode: JWT luôn có exp/iat ở runtime. */
export interface DecodedJwtPayload extends JwtPayload {
  exp: number;
  iat: number;
}

/**
 * User đã xác thực do JwtStrategy trả về và gắn vào `request.user`.
 * `roles` là danh sách roleId lấy tươi từ DB ở mỗi request.
 */
export interface JwtUser {
  id: number;
  username: string;
  roles: number[];
  mustChangePassword?: boolean;
}

export interface AuthenticatedRequest extends Request {
  user: JwtUser;
  cookies: Record<string, string | undefined>;
}
