import { ApiError } from '@onboarder/shared';

export interface FriendlyError {
  title: string;
  message: string;
}

/** Turns any error into a short title and sentence for the UI. Raw JSON is never shown. */
export function describeError(error: unknown): FriendlyError {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'network_error':
        return {
          title: 'Cannot reach the API server',
          message: 'Make sure it is running (pnpm dev starts it) and try again.',
        };
      case 'login_required':
        return { title: 'Please log in', message: 'Your session ended. Log in to continue.' };
      case 'analysis_not_found':
        return {
          title: 'Analysis not found',
          message: 'It may have been removed. Start a new analysis from the home page.',
        };
      case 'analysis_not_ready':
        return { title: 'Results are not ready yet', message: error.message };
      case 'ask_index_unavailable':
        return { title: 'Ask is not available yet', message: error.message };
      case 'api_key_required':
        return {
          title: 'This server needs an API key',
          message: `${error.message} Open Status in the top bar and enter it under “Connecting to someone else’s server?”.`,
        };
      case 'rate_limited':
        return { title: 'Too many questions at once', message: error.message };
      case 'conversation_not_found':
        return { title: 'Conversation expired', message: error.message };
      case 'validation_error': {
        const first = Array.isArray(error.details)
          ? (error.details[0] as { message?: unknown } | undefined)
          : undefined;
        return {
          title: 'That request was not valid',
          message: typeof first?.message === 'string' ? first.message : error.message,
        };
      }
      case 'invalid_response':
        return {
          title: 'Unexpected response',
          message: 'The API answered in a format this page does not understand. Try reloading.',
        };
      case 'http_error':
        return {
          title: 'Request failed',
          message: `The server answered with status ${error.status}.`,
        };
      case 'internal_error':
        return { title: 'Something went wrong on the server', message: 'Try again in a moment.' };
      default:
        return { title: 'Request failed', message: error.message };
    }
  }
  if (error instanceof Error && error.message)
    return { title: 'Something went wrong', message: error.message };
  return { title: 'Something went wrong', message: 'Try again in a moment.' };
}

export function isApiError(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}
