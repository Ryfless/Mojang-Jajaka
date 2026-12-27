// Class error kustom dengan status HTTP dan detail error validasi.
// Dilempar oleh: auth.validator.js, recaptcha.js, auth.service.js; ditangani oleh: src/middlewares/errorHandler.js.

// Representasikan error HTTP terstruktur beserta objek detail field errors (opsional).
class HttpError extends Error {
  constructor(status, message, errors) {
    super(message);
    this.status = status;
    if (errors) this.errors = errors;
  }
}

module.exports = HttpError;
