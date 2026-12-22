export class ApiError extends Error {
  /** status 0 means that the server could not be reached; 401 that the access is no longer valid. */
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
