import axios from 'axios';

export function errorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError<{ message?: unknown }>(error) && typeof error.response?.data?.message === 'string') {
    return error.response.data.message;
  }
  // Deliberate application errors (file validation, form rules) carry a useful message.
  if (!axios.isAxiosError(error) && error instanceof Error && error.message) return error.message;
  return fallback;
}
