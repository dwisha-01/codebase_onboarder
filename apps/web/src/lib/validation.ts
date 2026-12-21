import { parseGitHubUrl, validateRef } from '@onboarder/shared';

export interface AnalyzeFormErrors {
  url?: string;
  ref?: string;
}

/** Same rules as the server (shared code): https://github.com/owner/name and a safe branch/tag name. */
export function validateAnalyzeForm(values: { url: string; ref: string }): AnalyzeFormErrors {
  const errors: AnalyzeFormErrors = {};
  if (!values.url.trim()) errors.url = 'Enter a GitHub repository URL.';
  else {
    try {
      parseGitHubUrl(values.url);
    } catch (error) {
      errors.url = (error as Error).message;
    }
  }
  if (values.ref.trim()) {
    try {
      validateRef(values.ref);
    } catch (error) {
      errors.ref = (error as Error).message;
    }
  }
  return errors;
}

export const EXAMPLE_REPOSITORIES = [
  {
    url: 'https://github.com/pallets/flask',
    label: 'pallets/flask',
    description: 'Python web framework',
  },
  {
    url: 'https://github.com/expressjs/express',
    label: 'expressjs/express',
    description: 'Node.js web framework',
  },
  {
    url: 'https://github.com/gin-gonic/gin',
    label: 'gin-gonic/gin',
    description: 'Go HTTP framework',
  },
] as const;
