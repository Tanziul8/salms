// Small form validator. Collects errors per field and returns them as
//   {"field": ["message"]}  with HTTP 400, like the frontend expects.
const { badRequest } = require("./errors");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class Form {
  constructor(data, { partial = false } = {}) {
    this.data = data || {};
    this.partial = partial;
    this.errors = {};
    this.out = {};
  }

  has(name) {
    return Object.prototype.hasOwnProperty.call(this.data, name);
  }

  error(name, message) {
    (this.errors[name] ||= []).push(message);
    return this;
  }

  /** Text field. Options: required, max, allowBlank, trim, choices, email, url, transform. */
  str(name, opts = {}) {
    const { required = false, max, allowBlank = !required, choices, email, url, transform, def } = opts;
    if (!this.has(name) || this.data[name] === undefined) {
      if (required && !this.partial) this.error(name, "This field is required.");
      else if (def !== undefined && !this.partial) this.out[name] = def;
      return this;
    }
    let v = this.data[name];
    if (v === null) v = "";
    if (typeof v !== "string" && typeof v !== "number") return this.error(name, "Not a valid string.");
    v = String(v).trim();
    if (!v) {
      if (!allowBlank) return this.error(name, "This field may not be blank.");
      this.out[name] = "";
      return this;
    }
    if (max && v.length > max) return this.error(name, `Ensure this field has no more than ${max} characters.`);
    if (choices && !choices.includes(v)) return this.error(name, `"${v}" is not a valid choice.`);
    if (email && !EMAIL_RE.test(v)) return this.error(name, "Enter a valid email address.");
    if (url && !/^https?:\/\/[^\s]+\.[^\s]+/i.test(v)) return this.error(name, "Enter a valid URL.");
    this.out[name] = transform ? transform(v) : v;
    return this;
  }

  /** Whole number. Options: required, min, max, nullable. */
  int(name, opts = {}) {
    const { required = false, min, max, nullable = !required } = opts;
    if (!this.has(name)) {
      if (required && !this.partial) this.error(name, "This field is required.");
      return this;
    }
    const raw = this.data[name];
    if (raw === null || raw === "") {
      if (nullable) this.out[name] = null;
      else this.error(name, "A valid integer is required.");
      return this;
    }
    const v = Number(raw);
    if (!Number.isInteger(v)) return this.error(name, "A valid integer is required.");
    if (min !== undefined && v < min) return this.error(name, `Ensure this value is greater than or equal to ${min}.`);
    if (max !== undefined && v > max) return this.error(name, `Ensure this value is less than or equal to ${max}.`);
    this.out[name] = v;
    return this;
  }

  /** Money/decimal amount, kept as a string like "5.00". */
  decimal(name, { min = 0 } = {}) {
    if (!this.has(name)) return this;
    const v = Number(this.data[name]);
    if (this.data[name] === "" || Number.isNaN(v)) return this.error(name, "A valid number is required.");
    if (v < min) return this.error(name, "Must be zero or more.");
    this.out[name] = v.toFixed(2);
    return this;
  }

  /** true/false; also accepts "true"/"false"/"1"/"0" from multipart forms. */
  bool(name, { def } = {}) {
    if (!this.has(name)) {
      if (def !== undefined && !this.partial) this.out[name] = def;
      return this;
    }
    const v = this.data[name];
    if (v === true || v === false) this.out[name] = v;
    else if (["true", "True", "1", "on", 1].includes(v)) this.out[name] = true;
    else if (["false", "False", "0", "off", "", 0].includes(v)) this.out[name] = false;
    else this.error(name, "Must be a valid boolean.");
    return this;
  }

  date(name) {
    if (!this.has(name)) return this;
    const v = this.data[name];
    if (v === null || v === "") this.out[name] = null;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) this.out[name] = String(v);
    else this.error(name, "Date has wrong format. Use YYYY-MM-DD.");
    return this;
  }

  /** Throw 400 if anything failed; otherwise return the cleaned values. */
  done() {
    if (Object.keys(this.errors).length) throw badRequest(this.errors);
    return this.out;
  }
}

const form = (data, opts) => new Form(data, opts);

module.exports = { form, EMAIL_RE };
