// 任务系统：下载 / 安装 / 启动等异步任务的进度与日志
import { EventEmitter } from 'node:events';
import { newId, nowIso, humanBytes } from './util.js';

export const bus = new EventEmitter();
bus.setMaxListeners(100);

const jobs = new Map();
const MAX_JOBS = 60;

export class Job {
  constructor(type, title, extra = {}) {
    this.id = newId('job_');
    this.type = type; // download | install | launch | prepare | test
    this.title = title;
    this.status = 'queued'; // queued | running | done | error | cancelled
    this.progress = 0; // 0..100
    this.totalBytes = 0;
    this.doneBytes = 0;
    this.totalFiles = 0;
    this.doneFiles = 0;
    this.speed = 0; // B/s
    this.message = '';
    this.error = null;
    this.logs = [];
    this.createdAt = nowIso();
    this.startedAt = null;
    this.finishedAt = null;
    this.meta = extra;
    this.stage = null; // { index, total, name }
    this.stageStartedAt = null;
    this._samples = [];
    this._lastEmit = 0;
  }

  toJSON() {
    const percent = Math.round(this.progress * 10) / 10;
    return {
      id: this.id,
      type: this.type,
      title: this.title,
      status: this.status,
      progress: percent,
      totalBytes: this.totalBytes,
      doneBytes: this.doneBytes,
      totalBytesText: humanBytes(this.totalBytes),
      doneBytesText: humanBytes(this.doneBytes),
      totalFiles: this.totalFiles,
      doneFiles: this.doneFiles,
      speed: this.speed,
      speedText: this.speed > 0 ? `${humanBytes(this.speed)}/s` : '',
      message: this.message,
      error: this.error,
      stage: this.stage || null,
      stageStartedAt: this.stageStartedAt || null,
      // 统一进度对象（WPF 等客户端按此结构读取）
      progressInfo: {
        bytes: this.doneBytes,
        totalBytes: this.totalBytes,
        files: this.doneFiles,
        totalFiles: this.totalFiles,
        percent,
        message: this.message,
        stage: this.stage || null,
      },
      logs: this.logs.slice(-400),
      createdAt: this.createdAt,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      meta: this.meta,
    };
  }

  start() {
    this.status = 'running';
    this.startedAt = nowIso();
    this.emit(true);
    return this;
  }

  log(msg) {
    const line = `[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${msg}`;
    this.logs.push(line);
    if (this.logs.length > 800) this.logs.splice(0, this.logs.length - 800);
    this.emit();
  }

  setMessage(msg) {
    this.message = msg;
    this.emit(true);
  }

  setTotal(bytes) {
    this.totalBytes = Math.max(0, bytes | 0);
    this.recalc();
  }

  addTotal(bytes) {
    this.totalBytes += bytes | 0;
    this.recalc();
  }

  addBytes(n) {
    this.doneBytes += n | 0;
    this.recalc();
  }

  setFileProgress(done, total) {
    this.doneFiles = done;
    this.totalFiles = total;
    this.recalc();
  }

  /** 当前阶段（安装流程里逐阶段切换，前端可显示「阶段 2/4」） */
  setStage(index, total, name) {
    this.stage = { index, total, name };
    this.stageStartedAt = Date.now();
    this.emit(true);
  }

  recalc() {
    const now = Date.now();
    this._samples.push([now, this.doneBytes]);
    // 用 3 秒滑动窗口估算速度：大量小文件时进度回调很密集，短窗口会被采样抖动放大数倍
    while (this._samples.length > 2 && now - this._samples[0][0] > 3000) this._samples.shift();
    if (this._samples.length >= 2) {
      const [t0, b0] = this._samples[0];
      const dt = (now - t0) / 1000;
      if (dt > 1) this.speed = Math.max(0, (this.doneBytes - b0) / dt);
    }
    // 多阶段任务：安装 MC 文件时总字节会远超已下载的整合包体积，进度条不能先跳到 99% 再回落
    if (this.totalBytes > 0) {
      let percent = Math.min(99.5, (this.doneBytes / this.totalBytes) * 100);
      if (percent < (this._percentFloor || 0)) percent = this._percentFloor;
      else this._percentFloor = percent;
      this.progress = percent;
    } else if (this.totalFiles > 0) {
      this.progress = Math.min(99.5, (this.doneFiles / this.totalFiles) * 100);
    }
    this.emit();
  }

  emit(force = false) {
    const now = Date.now();
    if (!force && now - this._lastEmit < 220) return;
    this._lastEmit = now;
    bus.emit('job', this.toJSON());
  }

  done(message = '完成') {
    this.status = 'done';
    this.progress = 100;
    this.message = message;
    this.finishedAt = nowIso();
    this.emit(true);
  }

  fail(err) {
    this.status = 'error';
    this.error = err instanceof Error ? err.message : String(err);
    this.message = '失败';
    this.finishedAt = nowIso();
    this.emit(true);
  }

  cancel() {
    if (this.status === 'done' || this.status === 'error') return;
    this.status = 'cancelled';
    this.message = '已取消';
    this.finishedAt = nowIso();
    this.emit(true);
  }
}

export function createJob(type, title, extra) {
  const job = new Job(type, title, extra);
  jobs.set(job.id, job);
  // 限制历史数量
  if (jobs.size > MAX_JOBS) {
    for (const [id, j] of jobs) {
      if (j.status !== 'running' && j.status !== 'queued') {
        jobs.delete(id);
        if (jobs.size <= MAX_JOBS) break;
      }
    }
  }
  bus.emit('job', job.toJSON());
  return job;
}

export function getJob(id) {
  return jobs.get(id) || null;
}

export function listJobs() {
  return [...jobs.values()].sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1)).map((j) => j.toJSON());
}

export function clearFinishedJobs() {
  for (const [id, j] of jobs) {
    if (j.status !== 'running' && j.status !== 'queued') jobs.delete(id);
  }
  bus.emit('jobs-cleared');
  return { ok: true };
}

/** 包装：创建任务并执行；fn(job) 返回结果；自动 start/done/fail */
export function runJob(type, title, fn, extra = {}) {
  const job = createJob(type, title, extra);
  job.start();
  Promise.resolve()
    .then(() => fn(job))
    .then((result) => {
      if (job.status === 'cancelled') return;
      job.done(typeof result === 'string' ? result : '完成');
    })
    .catch((err) => {
      if (job.status === 'cancelled') return;
      job.log(`错误: ${err?.message || err}`);
      job.fail(err);
    });
  return job;
}
