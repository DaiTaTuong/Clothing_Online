import { createHmac } from 'node:crypto';
import {
  CognitoIdentityProviderClient,
  SignUpCommand,
  ConfirmSignUpCommand,
  ResendConfirmationCodeCommand,
  InitiateAuthCommand,
  ForgotPasswordCommand,
  ConfirmForgotPasswordCommand,
  ChangePasswordCommand,
  GlobalSignOutCommand,
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  AdminAddUserToGroupCommand,
  CreateGroupCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { fail } from './store.mjs';

let cachedKey = '';
let cachedClient = null;
let cachedVerifier = null;

function readConfig() {
  const userPoolId = (process.env.COGNITO_USER_POOL_ID || '').trim();
  const clientId = (process.env.COGNITO_CLIENT_ID || '').trim();
  const clientSecret = (process.env.COGNITO_CLIENT_SECRET || '').trim();
  const inferredRegion = userPoolId.includes('_') ? userPoolId.split('_')[0] : 'ap-southeast-1';
  const region = (process.env.COGNITO_REGION || inferredRegion || 'ap-southeast-1').trim();
  return { userPoolId, clientId, clientSecret, region };
}

export function isCognitoEnabled() {
  const { userPoolId, clientId } = readConfig();
  return Boolean(userPoolId && clientId);
}

function getRuntime() {
  const cfg = readConfig();
  if (!cfg.userPoolId || !cfg.clientId) {
    throw fail(503, 'COGNITO_NOT_CONFIGURED', 'Hệ thống xác thực email (Cognito) chưa được cấu hình.');
  }
  const key = `${cfg.region}|${cfg.userPoolId}|${cfg.clientId}`;
  if (key !== cachedKey || !cachedClient || !cachedVerifier) {
    cachedKey = key;
    cachedClient = new CognitoIdentityProviderClient({ region: cfg.region });
    cachedVerifier = CognitoJwtVerifier.create({
      userPoolId: cfg.userPoolId,
      tokenUse: 'id',
      clientId: cfg.clientId,
    });
  }
  return { cfg, client: cachedClient, verifier: cachedVerifier };
}

function computeSecretHash(username, clientId, clientSecret) {
  if (!clientSecret) return undefined;
  return createHmac('sha256', clientSecret).update(`${username}${clientId}`).digest('base64');
}

function mapCognitoError(err) {
  const name = err?.name || err?.__type || '';
  const msg = String(err?.message || '');

  switch (name) {
    case 'UsernameExistsException':
      return fail(409, 'EMAIL_EXISTS', 'Email này đã được đăng ký.');
    case 'UserNotConfirmedException':
      return fail(403, 'EMAIL_NOT_VERIFIED', 'Email chưa được xác thực. Vui lòng nhập mã OTP gửi tới email của bạn.');
    case 'CodeMismatchException':
      return fail(400, 'INVALID_CODE', 'Mã xác thực OTP không đúng.');
    case 'ExpiredCodeException':
      return fail(400, 'CODE_EXPIRED', 'Mã xác thực OTP đã hết hạn. Vui lòng gửi lại mã mới.');
    case 'InvalidPasswordException':
      return fail(
        422,
        'WEAK_PASSWORD',
        'Mật khẩu chưa đủ mạnh (cần tối thiểu 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt).'
      );
    case 'NotAuthorizedException':
      if (/USER_PASSWORD_AUTH/i.test(msg)) {
        return fail(
          503,
          'AUTH_FLOW_DISABLED',
          'Chưa bật ALLOW_USER_PASSWORD_AUTH trên Cognito App client.'
        );
      }
      if (/SECRET_HASH/i.test(msg)) {
        return fail(503, 'SECRET_HASH_ERROR', 'Cấu hình COGNITO_CLIENT_SECRET chưa khớp với App client.');
      }
      if (/Incorrect username or password/i.test(msg)) {
        return fail(401, 'INVALID_LOGIN', 'Email hoặc mật khẩu chưa đúng.');
      }
      if (/Password attempts exceeded/i.test(msg)) {
        return fail(429, 'RATE_LIMIT', 'Bạn đã nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau.');
      }
      if (/Access Token has been revoked|Invalid Access Token|Access Token has expired/i.test(msg)) {
        return fail(401, 'SESSION_EXPIRED', 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
      }
      return fail(401, 'INVALID_LOGIN', 'Thông tin đăng nhập hoặc mật khẩu hiện tại chưa đúng.');
    case 'UserNotFoundException':
      return fail(401, 'INVALID_LOGIN', 'Email hoặc mật khẩu chưa đúng.');
    case 'LimitExceededException':
    case 'TooManyRequestsException':
    case 'TooManyFailedAttemptsException':
      return fail(429, 'RATE_LIMIT', 'Bạn thao tác quá nhanh hoặc vượt giới hạn gửi email. Vui lòng thử lại sau ít phút.');
    case 'InvalidParameterException':
      if (/USER_PASSWORD_AUTH/i.test(msg)) {
        return fail(503, 'AUTH_FLOW_DISABLED', 'Chưa bật ALLOW_USER_PASSWORD_AUTH trên Cognito App client.');
      }
      if (/Cannot reset password for the user as there is no registered\/verified email/i.test(msg)) {
        return fail(400, 'EMAIL_NOT_VERIFIED', 'Tài khoản chưa xác thực email nên không thể đặt lại mật khẩu.');
      }
      return fail(422, 'INVALID_INPUT', 'Thông tin gửi lên chưa hợp lệ.');
    default:
      if (err?.status) return err;
      return fail(502, 'COGNITO_ERROR', 'Không thể kết nối dịch vụ xác thực. Vui lòng thử lại sau.');
  }
}

async function call(fn) {
  try {
    return await fn();
  } catch (err) {
    throw mapCognitoError(err);
  }
}

export async function cognitoSignUp({ email, password, name }) {
  const { cfg, client } = getRuntime();
  const hash = computeSecretHash(email, cfg.clientId, cfg.clientSecret);
  const res = await call(() =>
    client.send(
      new SignUpCommand({
        ClientId: cfg.clientId,
        Username: email,
        Password: password,
        ...(hash ? { SecretHash: hash } : {}),
        UserAttributes: [
          { Name: 'email', Value: email },
          { Name: 'name', Value: name },
        ],
      })
    )
  );
  return {
    userSub: res.UserSub,
    confirmed: Boolean(res.UserConfirmed),
    destination: res.CodeDeliveryDetails?.Destination || email,
  };
}

export async function cognitoConfirmSignUp({ email, code }) {
  const { cfg, client } = getRuntime();
  const hash = computeSecretHash(email, cfg.clientId, cfg.clientSecret);
  await call(() =>
    client.send(
      new ConfirmSignUpCommand({
        ClientId: cfg.clientId,
        Username: email,
        ConfirmationCode: code,
        ...(hash ? { SecretHash: hash } : {}),
      })
    )
  );
}

export async function cognitoResendCode({ email }) {
  const { cfg, client } = getRuntime();
  const hash = computeSecretHash(email, cfg.clientId, cfg.clientSecret);
  const res = await call(() =>
    client.send(
      new ResendConfirmationCodeCommand({
        ClientId: cfg.clientId,
        Username: email,
        ...(hash ? { SecretHash: hash } : {}),
      })
    )
  );
  return { destination: res.CodeDeliveryDetails?.Destination || email };
}

export async function cognitoSignIn({ email, password }) {
  const { cfg, client, verifier } = getRuntime();
  const hash = computeSecretHash(email, cfg.clientId, cfg.clientSecret);
  const res = await call(() =>
    client.send(
      new InitiateAuthCommand({
        AuthFlow: 'USER_PASSWORD_AUTH',
        ClientId: cfg.clientId,
        AuthParameters: {
          USERNAME: email,
          PASSWORD: password,
          ...(hash ? { SECRET_HASH: hash } : {}),
        },
      })
    )
  );
  if (res.ChallengeName) {
    throw fail(403, 'AUTH_CHALLENGE', `Tài khoản yêu cầu bước xác thực bổ sung (${res.ChallengeName}).`);
  }
  const auth = res.AuthenticationResult;
  if (!auth?.IdToken || !auth?.AccessToken) {
    throw fail(401, 'INVALID_LOGIN', 'Không nhận được token hợp lệ từ Cognito.');
  }
  const claims = await call(() => verifier.verify(auth.IdToken));
  const groups = Array.isArray(claims['cognito:groups']) ? claims['cognito:groups'] : [];
  const role =
    groups.includes('tech_admin') || groups.includes('admin')
      ? 'tech_admin'
      : groups.includes('store_staff')
        ? 'store_staff'
        : groups.includes('store_owner')
          ? 'store_owner'
          : 'member';
  return {
    sub: String(claims.sub),
    email: String(claims.email || email).toLowerCase(),
    name: String(claims.name || email.split('@')[0]),
    role,
    accessToken: auth.AccessToken,
  };
}

export async function cognitoAdminCreateUser({ email, password, name, role }) {
  const { cfg, client } = getRuntime();
  const created = await call(() =>
    client.send(
      new AdminCreateUserCommand({
        UserPoolId: cfg.userPoolId,
        Username: email,
        MessageAction: 'SUPPRESS',
        UserAttributes: [
          { Name: 'email', Value: email },
          { Name: 'email_verified', Value: 'true' },
          { Name: 'name', Value: name },
        ],
      })
    )
  );
  await call(() =>
    client.send(
      new AdminSetUserPasswordCommand({
        UserPoolId: cfg.userPoolId,
        Username: email,
        Password: password,
        Permanent: true,
      })
    )
  );
  try {
    await client.send(new CreateGroupCommand({ UserPoolId: cfg.userPoolId, GroupName: role }));
  } catch (err) {
    if (err?.name !== 'GroupExistsException') throw mapCognitoError(err);
  }
  await call(() =>
    client.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: cfg.userPoolId,
        Username: email,
        GroupName: role,
      })
    )
  );
  const subAttr = created.User?.Attributes?.find(a => a.Name === 'sub')?.Value;
  return {
    sub: String(subAttr || created.User?.Username || email),
    email,
    name,
    role,
  };
}

export async function cognitoForgotPassword({ email }) {
  const { cfg, client } = getRuntime();
  const hash = computeSecretHash(email, cfg.clientId, cfg.clientSecret);
  const res = await call(() =>
    client.send(
      new ForgotPasswordCommand({
        ClientId: cfg.clientId,
        Username: email,
        ...(hash ? { SecretHash: hash } : {}),
      })
    )
  );
  return { destination: res.CodeDeliveryDetails?.Destination || email };
}

export async function cognitoConfirmForgotPassword({ email, code, newPassword }) {
  const { cfg, client } = getRuntime();
  const hash = computeSecretHash(email, cfg.clientId, cfg.clientSecret);
  await call(() =>
    client.send(
      new ConfirmForgotPasswordCommand({
        ClientId: cfg.clientId,
        Username: email,
        ConfirmationCode: code,
        Password: newPassword,
        ...(hash ? { SecretHash: hash } : {}),
      })
    )
  );
}

export async function cognitoChangePassword({ accessToken, previousPassword, proposedPassword }) {
  const { client } = getRuntime();
  await call(() =>
    client.send(
      new ChangePasswordCommand({
        AccessToken: accessToken,
        PreviousPassword: previousPassword,
        ProposedPassword: proposedPassword,
      })
    )
  );
}

export async function cognitoGlobalSignOut({ accessToken }) {
  if (!accessToken || !isCognitoEnabled()) return;
  try {
    const { client } = getRuntime();
    await client.send(new GlobalSignOutCommand({ AccessToken: accessToken }));
  } catch {
    // Ignore revoke errors during logout so local session is always cleared
  }
}
