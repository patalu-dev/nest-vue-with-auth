import { UsersController } from './users.controller';
import { UsersService } from './users.service';

describe('UsersController', () => {
  const req = { user: { id: 7, username: 'actor', roles: [1] } };
  let controller: UsersController;
  let service: {
    create: jest.Mock;
    findAll: jest.Mock;
    exportAll: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
    remove: jest.Mock;
    hardRemove: jest.Mock;
    restore: jest.Mock;
    resetPassword: jest.Mock;
  };

  beforeEach(() => {
    service = {
      create: jest.fn(),
      findAll: jest.fn(),
      exportAll: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      hardRemove: jest.fn(),
      restore: jest.fn(),
      resetPassword: jest.fn(),
    };
    controller = new UsersController(service as unknown as UsersService);
  });

  it('create chuyển DTO và current user xuống service', () => {
    const dto = { name: 'A', username: 'a' } as any;
    controller.create(dto, req);
    expect(service.create).toHaveBeenCalledWith(dto, req.user);
  });

  it('findAll/export chuyển query xuống service', () => {
    const query = { page: 2, limit: 20 };
    controller.findAll(query, req);
    expect(service.findAll).toHaveBeenCalledWith(query, req.user);

    controller.exportUsers(query, req);
    expect(service.exportAll).toHaveBeenCalledWith(query, req.user);
  });

  it('findOne chuyển id đã parse', () => {
    controller.findOne(5, req);
    expect(service.findOne).toHaveBeenCalledWith(5, req.user);
  });

  it('update/remove chuyển id + payload + current user', () => {
    const dto = { name: 'B' } as any;
    controller.update(5, dto, req);
    expect(service.update).toHaveBeenCalledWith(5, dto, req.user);

    controller.remove(5, req);
    expect(service.remove).toHaveBeenCalledWith(5, req.user);

    controller.hardRemove(5, req);
    expect(service.hardRemove).toHaveBeenCalledWith(5, req.user);
  });

  it('restore/reset-password gọi đúng service', () => {
    controller.restore(5, req);
    expect(service.restore).toHaveBeenCalledWith(5, req.user);

    controller.resetPassword(5, req);
    expect(service.resetPassword).toHaveBeenCalledWith(5, req.user);
  });
});
