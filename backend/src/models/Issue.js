import mongoose from "mongoose";
const { Schema } = mongoose;

const images = new Schema({ read: String, zoom: String, thumb: String }, { _id: false });

const page = new Schema(
  { pageNo: { type: Number, required: true }, width: Number, height: Number, images },
  { _id: false }
);

const sourceFileFields = {
  driveFileId: String,
  uploadId: Schema.Types.ObjectId, // มาจากการอัปโหลดในหน้า Admin (แทน driveFileId)
  name: String,
  md5: String,
  size: Number,
  modifiedTime: Date,
};

const issueSchema = new Schema(
  {
    issueDate: { type: String, required: true, unique: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    issueNo: String,
    issueTitle: String,
    status: { type: String, enum: ["ready", "unpublished"], default: "ready" },
    publishAt: { type: Date, required: true },
    pageCount: Number,
    version: { type: Number, default: 1 },
    storagePrefix: String,
    cover: { large: String, thumb: String },
    pages: [page],
    sourceFile: new Schema(sourceFileFields, { _id: false }),
    files: [
      new Schema(
        { ...sourceFileFields, version: Number, storagePrefix: String, processedAt: Date },
        { _id: false }
      ),
    ],
    settingsOverride: { type: Schema.Types.Mixed, default: undefined }, // ค่า Flipbook เฉพาะฉบับ
    lastError: { type: String, default: null },
  },
  { timestamps: true, collection: "issues" }
);
issueSchema.index({ status: 1, publishAt: -1 });

export default mongoose.model("Issue", issueSchema);