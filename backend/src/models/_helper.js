export const money = {
  type: "Decimal128",
  required: true,
  get: (v) => (v == null ? v : v.toString()),
};

export const jsonOptions = {
  toJSON: { getters: true, virtuals: false, versionKey: false },
  toObject: { getters: true },
};