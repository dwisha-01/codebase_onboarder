import { ApiError } from '@onboarder/shared';

export interface ErrorText {
  title: string;
  message: string;
  /** The fix is in Settings (wrong address, server down, missing API key). */
  checkSettings: boolean;
}

/** Plain-language title and message for any error the app can hit. */
export function describeError(error: unknown): ErrorText {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'network_error':
        return {
          title: 'Can’t reach the server',
          message:
            'Check that the server is running, that your phone is on the same network, and the address in Settings.',
          checkSettings: true,
        };
      case 'api_key_required':
      case 'invalid_api_key':
        return {
          title: 'This server needs an API key',
          message: error.message,
          checkSettings: true,
        };
      case 'login_required':
        return { title: 'Signed out', message: 'Log in again to continue.', checkSettings: false };
      case 'invalid_response':
        return {
          title: 'Unexpected answer from the server',
          message:
            'The server may be a different version of Codebase Onboarder than this app. Update both.',
          checkSettings: false,
        };
      case 'not_found':
      case 'analysis_not_found':
        return {
          title: 'Not found',
          message: 'It may have been removed. Start a new analysis from Home.',
          checkSettings: false,
        };
      default:
        return { title: 'Something went wrong', message: error.message, checkSettings: false };
    }
  }
  return {
    title: 'Something went wrong',
    message: error instanceof Error ? error.message : String(error),
    checkSettings: false,
  };
}
