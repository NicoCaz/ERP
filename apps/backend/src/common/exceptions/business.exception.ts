export class BusinessException extends Error {
  constructor(
    public readonly message: string,
    public readonly statusCode: number = 400,
    public readonly errorCode?: string,
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}
