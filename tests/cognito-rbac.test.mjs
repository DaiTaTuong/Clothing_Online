import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  CognitoIdentityProviderClient,
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  CreateGroupCommand,
  AdminAddUserToGroupCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import {
  isCognitoEnabled,
  cognitoSignIn,
  cognitoAdminCreateUser,
  cognitoGlobalSignOut,
} from '../backend/src/platform/cognito.mjs';

test('Cognito RBAC theo nhóm (cognito:groups) và quản trị user bằng mock AWS SDK', async t => {
  const prevEnv = {
    COGNITO_REGION: process.env.COGNITO_REGION,
    COGNITO_USER_POOL_ID: process.env.COGNITO_USER_POOL_ID,
    COGNITO_CLIENT_ID: process.env.COGNITO_CLIENT_ID,
    COGNITO_CLIENT_SECRET: process.env.COGNITO_CLIENT_SECRET,
  };

  process.env.COGNITO_REGION = 'ap-southeast-1';
  process.env.COGNITO_USER_POOL_ID = 'ap-southeast-1_MockPool01';
  process.env.COGNITO_CLIENT_ID = 'mock-client-id-123';
  process.env.COGNITO_CLIENT_SECRET = 'mock-client-secret-xyz';

  let activeClaims = {};
  let sendHandler = async () => ({});

  const verifierMock = mock.method(CognitoJwtVerifier, 'create', () => ({
    verify: async () => activeClaims,
  }));
  const sendMock = mock.method(CognitoIdentityProviderClient.prototype, 'send', async command =>
    sendHandler(command)
  );

  t.after(() => {
    verifierMock.mock.restore();
    sendMock.mock.restore();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  await t.test('isCognitoEnabled phản ánh đúng biến môi trường', () => {
    assert.equal(isCognitoEnabled(), true);
  });

  await t.test('ánh xạ đúng cognito:groups sang tech_admin, store_staff, store_owner và member', async () => {
    sendHandler = async () => ({
      AuthenticationResult: {
        IdToken: 'fake-id-token',
        AccessToken: 'fake-access-token',
      },
    });

    const cases = [
      { groups: ['tech_admin'], expectedRole: 'tech_admin' },
      { groups: ['admin'], expectedRole: 'tech_admin' },
      { groups: ['store_staff'], expectedRole: 'store_staff' },
      { groups: ['store_owner'], expectedRole: 'store_owner' },
      { groups: ['tech_admin', 'store_owner'], expectedRole: 'tech_admin' },
      { groups: [], expectedRole: 'member' },
      { groups: undefined, expectedRole: 'member' },
    ];

    for (const c of cases) {
      activeClaims = {
        sub: 'sub-user-01',
        email: 'User@Example.com',
        name: 'Người dùng Test',
        ...(c.groups !== undefined ? { 'cognito:groups': c.groups } : {}),
      };
      const user = await cognitoSignIn({ email: 'user@example.com', password: 'StrongPassword1!' });
      assert.equal(user.role, c.expectedRole, `groups=${JSON.stringify(c.groups)} phải ánh xạ thành ${c.expectedRole}`);
      assert.equal(user.email, 'user@example.com');
      assert.equal(user.accessToken, 'fake-access-token');
    }
  });

  await t.test('cognitoAdminCreateUser tạo user, đặt mật khẩu vĩnh viễn, chịu lỗi GroupExistsException và gán group', async () => {
    const calledCommands = [];
    sendHandler = async command => {
      calledCommands.push(command);
      if (command instanceof AdminCreateUserCommand) {
        return {
          User: {
            Username: 'staff@forme.test',
            Attributes: [{ Name: 'sub', Value: 'cognito-sub-staff-1' }],
          },
        };
      }
      if (command instanceof CreateGroupCommand) {
        const err = new Error('Group already exists');
        err.name = 'GroupExistsException';
        throw err;
      }
      return {};
    };

    const created = await cognitoAdminCreateUser({
      email: 'staff@forme.test',
      password: 'StrongPassword1!',
      name: 'Nhân viên Kho',
      role: 'store_staff',
    });

    assert.deepEqual(created, {
      sub: 'cognito-sub-staff-1',
      email: 'staff@forme.test',
      name: 'Nhân viên Kho',
      role: 'store_staff',
    });
    assert.ok(calledCommands[0] instanceof AdminCreateUserCommand);
    assert.ok(calledCommands[1] instanceof AdminSetUserPasswordCommand);
    assert.ok(calledCommands[2] instanceof CreateGroupCommand);
    assert.ok(calledCommands[3] instanceof AdminAddUserToGroupCommand);
    assert.equal(calledCommands[3].input.GroupName, 'store_staff');
  });

  await t.test('chuẩn hóa lỗi Cognito sang HTTP status & error code đúng', async () => {
    sendHandler = async () => {
      const err = new Error('Incorrect username or password.');
      err.name = 'NotAuthorizedException';
      throw err;
    };
    await assert.rejects(
      () => cognitoSignIn({ email: 'a@b.com', password: 'wrong' }),
      err => err.status === 401 && err.code === 'INVALID_LOGIN'
    );

    sendHandler = async () => {
      const err = new Error('USER_PASSWORD_AUTH flow not enabled for this client');
      err.name = 'InvalidParameterException';
      throw err;
    };
    await assert.rejects(
      () => cognitoSignIn({ email: 'a@b.com', password: 'pw' }),
      err => err.status === 503 && err.code === 'AUTH_FLOW_DISABLED'
    );

    sendHandler = async () => {
      const err = new Error('Rate exceeded');
      err.name = 'TooManyRequestsException';
      throw err;
    };
    await assert.rejects(
      () => cognitoSignIn({ email: 'a@b.com', password: 'pw' }),
      err => err.status === 429 && err.code === 'RATE_LIMIT'
    );
  });

  await t.test('cognitoGlobalSignOut bỏ qua lỗi thu hồi để luôn xóa session local', async () => {
    sendHandler = async () => {
      throw new Error('network error');
    };
    await assert.doesNotReject(() => cognitoGlobalSignOut({ accessToken: 'tok-123' }));
  });
});
