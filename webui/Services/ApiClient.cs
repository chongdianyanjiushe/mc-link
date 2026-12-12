using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace MCLink.App.Services
{
    /// <summary>后端返回的业务错误（带 HTTP 状态码和可读消息）。</summary>
    public sealed class ApiException : Exception
    {
        public int Status { get; }
        public string? Detail { get; }

        public ApiException(string message, int status, string? detail = null) : base(message)
        {
            Status = status;
            Detail = detail;
        }
    }

    /// <summary>
    /// MCLink 后端 REST 客户端。
    /// 统一 baseUrl、超时、错误消息（中文可读）、JSON（System.Text.Json 源生成友好的宽松解析）。
    /// 所有方法都是 async，绝不在 UI 线程阻塞。
    /// </summary>
    public sealed class ApiClient : IDisposable
    {
        private readonly HttpClient _http;
        private string _baseUrl;

        public static readonly JsonSerializerOptions Json = new()
        {
            PropertyNameCaseInsensitive = true,
            NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowReadingFromString,
        };

        public string BaseUrl => _baseUrl;

        public ApiClient(string baseUrl, TimeSpan? timeout = null)
        {
            _baseUrl = NormalizeBase(baseUrl);
            _http = new HttpClient(new HttpClientHandler
            {
                AutomaticDecompression = System.Net.DecompressionMethods.All,
                UseProxy = false,
            })
            {
                Timeout = timeout ?? TimeSpan.FromSeconds(40),
            };
            _http.DefaultRequestHeaders.UserAgent.ParseAdd("MCLink.App/1.4 (+wpf)");
            _http.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        }

        public static string NormalizeBase(string? url)
        {
            var u = (url ?? "").Trim();
            if (u.Length == 0) u = "http://127.0.0.1:23777";
            if (!u.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !u.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                u = "http://" + u;
            return u.TrimEnd('/');
        }

        public void Rebase(string url) => _baseUrl = NormalizeBase(url);

        /// <summary>拼接查询串（跳过 null / 空值）。</summary>
        public static string Query(params (string key, object? value)[] items)
        {
            var sb = new StringBuilder();
            foreach (var (key, value) in items)
            {
                if (value == null) continue;
                var s = value is string str ? str : Convert.ToString(value, CultureInfo.InvariantCulture) ?? "";
                if (s.Length == 0) continue;
                sb.Append(sb.Length == 0 ? '?' : '&');
                sb.Append(Uri.EscapeDataString(key)).Append('=').Append(Uri.EscapeDataString(s));
            }
            return sb.ToString();
        }

        private Uri Build(string path, string? query = null)
            => new(_baseUrl + "/" + path.TrimStart('/') + (query ?? ""));

        /// <summary>GET 并解析为 JsonDocument（调用方负责 Dispose）。</summary>
        public async Task<JsonDocument> GetJsonAsync(string path, string? query = null, CancellationToken ct = default)
            => await SendJsonAsync(HttpMethod.Get, path, null, query, ct).ConfigureAwait(false);

        public async Task<JsonDocument> PostJsonAsync(string path, object? body = null, string? query = null, CancellationToken ct = default)
            => await SendJsonAsync(HttpMethod.Post, path, body, query, ct).ConfigureAwait(false);

        public async Task<JsonDocument> PutJsonAsync(string path, object? body = null, string? query = null, CancellationToken ct = default)
            => await SendJsonAsync(HttpMethod.Put, path, body, query, ct).ConfigureAwait(false);

        public async Task<JsonDocument> PatchJsonAsync(string path, object? body = null, string? query = null, CancellationToken ct = default)
            => await SendJsonAsync(new HttpMethod("PATCH"), path, body, query, ct).ConfigureAwait(false);

        public async Task<JsonDocument> DeleteJsonAsync(string path, string? query = null, CancellationToken ct = default)
            => await SendJsonAsync(HttpMethod.Delete, path, null, query, ct).ConfigureAwait(false);

        private async Task<JsonDocument> SendJsonAsync(HttpMethod method, string path, object? body, string? query, CancellationToken ct)
        {
            using var req = new HttpRequestMessage(method, Build(path, query));
            if (body != null)
            {
                var json = body is string s ? s : JsonSerializer.Serialize(body, Json);
                req.Content = new StringContent(json, Encoding.UTF8, "application/json");
            }
            try
            {
                using var res = await _http.SendAsync(req, HttpCompletionOption.ResponseContentRead, ct).ConfigureAwait(false);
                var text = await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
                if (!res.IsSuccessStatusCode)
                {
                    var msg = ExtractError(text);
                    throw new ApiException(msg ?? $"请求失败（HTTP {(int)res.StatusCode}）", (int)res.StatusCode);
                }
                if (string.IsNullOrWhiteSpace(text)) return JsonDocument.Parse("{}");
                try
                {
                    return JsonDocument.Parse(text);
                }
                catch (JsonException)
                {
                    throw new ApiException("后端返回了非 JSON 内容（可能不是 MCLink 服务）", (int)res.StatusCode);
                }
            }
            catch (TaskCanceledException) when (!ct.IsCancellationRequested)
            {
                throw new ApiException("请求超时，后端响应过慢（可稍后重试）", 408);
            }
            catch (HttpRequestException e)
            {
                throw new ApiException($"无法连接到 MCLink 服务（{_baseUrl}）", 0, e.Message);
            }
        }

        /// <summary>POST 一个请求，只关心是否成功（用于 open-folder / stop 之类）。</summary>
        public async Task PostVoidAsync(string path, object? body = null, CancellationToken ct = default)
        {
            using var _ = await PostJsonAsync(path, body, null, ct).ConfigureAwait(false);
        }

        /// <summary>获取原始字节（图片代理用）。</summary>
        public async Task<byte[]?> GetBytesAsync(string path, string? query = null, CancellationToken ct = default)
        {
            try
            {
                using var res = await _http.GetAsync(Build(path, query), ct).ConfigureAwait(false);
                if (!res.IsSuccessStatusCode) return null;
                return await res.Content.ReadAsByteArrayAsync(ct).ConfigureAwait(false);
            }
            catch
            {
                return null;
            }
        }

        /// <summary>图片代理 URL：所有外网图片都从这里取（后端有磁盘缓存 + 魔数校验 + webp→png 转换）。</summary>
        public string ImageUrl(string? src, string? format = null, string? group = null)
        {
            if (string.IsNullOrWhiteSpace(src)) return "";
            return _baseUrl + "/api/image" + Query(("src", src), ("format", format), ("group", group));
        }

        private static string? ExtractError(string text)
        {
            if (string.IsNullOrWhiteSpace(text)) return null;
            try
            {
                using var doc = JsonDocument.Parse(text);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    foreach (var key in new[] { "error", "message", "detail" })
                    {
                        if (doc.RootElement.TryGetProperty(key, out var e) && e.ValueKind == JsonValueKind.String)
                        {
                            var v = e.GetString();
                            if (!string.IsNullOrWhiteSpace(v)) return v;
                        }
                    }
                }
            }
            catch (JsonException)
            {
                var t = text.Trim();
                if (t.Length <= 180 && !t.StartsWith('<')) return t;
            }
            return null;
        }

        public void Dispose() => _http.Dispose();
    }

    /// <summary>JsonDocument / JsonElement 的便捷读取扩展（后端字段可能缺失或类型变化）。</summary>
    public static class JsonExt
    {
        public static JsonElement? Prop(this JsonElement e, string name)
        {
            if (e.ValueKind != JsonValueKind.Object) return null;
            return e.TryGetProperty(name, out var v) && v.ValueKind != JsonValueKind.Null && v.ValueKind != JsonValueKind.Undefined ? v : null;
        }

        public static string Str(this JsonElement e, string name, string def = "")
        {
            var v = e.Prop(name);
            if (v == null) return def;
            return v.Value.ValueKind switch
            {
                JsonValueKind.String => v.Value.GetString() ?? def,
                JsonValueKind.Number => v.Value.GetRawText(),
                JsonValueKind.True => "true",
                JsonValueKind.False => "false",
                _ => def,
            };
        }

        /// <summary>多字段别名取值：Str(e, "name", "title") 取第一个非空字段。</summary>
        public static string Str(this JsonElement e, string name1, string name2, string def = "")
        {
            var a = e.Str(name1);
            return a.Length > 0 ? a : e.Str(name2, def);
        }

        public static string Str(this JsonElement e, string name1, string name2, string name3, string def = "")
        {
            var a = e.Str(name1, name2);
            return a.Length > 0 ? a : e.Str(name3, def);
        }

        public static long Num(this JsonElement e, string name, long def = 0)
        {
            var v = e.Prop(name);
            if (v == null) return def;
            switch (v.Value.ValueKind)
            {
                case JsonValueKind.Number:
                    return v.Value.TryGetInt64(out var i) ? i : (long)v.Value.GetDouble();
                case JsonValueKind.String:
                    return long.TryParse(v.Value.GetString(), NumberStyles.Any, CultureInfo.InvariantCulture, out var s) ? s : def;
                default:
                    return def;
            }
        }

        public static double Dbl(this JsonElement e, string name, double def = 0)
        {
            var v = e.Prop(name);
            if (v == null) return def;
            switch (v.Value.ValueKind)
            {
                case JsonValueKind.Number:
                    return v.Value.TryGetDouble(out var d) ? d : def;
                case JsonValueKind.String:
                    return double.TryParse(v.Value.GetString(), NumberStyles.Any, CultureInfo.InvariantCulture, out var s) ? s : def;
                default:
                    return def;
            }
        }

        public static bool Bool(this JsonElement e, string name, bool def = false)
        {
            var v = e.Prop(name);
            if (v == null) return def;
            return v.Value.ValueKind switch
            {
                JsonValueKind.True => true,
                JsonValueKind.False => false,
                JsonValueKind.Number => v.Value.GetDouble() != 0,
                JsonValueKind.String => bool.TryParse(v.Value.GetString(), out var b) ? b : def,
                _ => def,
            };
        }

        public static List<string> StrList(this JsonElement e, string name)
        {
            var list = new List<string>();
            var v = e.Prop(name);
            if (v == null) return list;
            if (v.Value.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in v.Value.EnumerateArray())
                {
                    if (item.ValueKind == JsonValueKind.String)
                    {
                        var s = item.GetString();
                        if (!string.IsNullOrWhiteSpace(s)) list.Add(s!);
                    }
                    else if (item.ValueKind == JsonValueKind.Number)
                    {
                        list.Add(item.GetRawText());
                    }
                    else if (item.ValueKind == JsonValueKind.Object)
                    {
                        var s = item.Str("name", "title");
                        if (!string.IsNullOrWhiteSpace(s)) list.Add(s);
                    }
                }
            }
            else if (v.Value.ValueKind == JsonValueKind.String)
            {
                var s = v.Value.GetString();
                if (!string.IsNullOrWhiteSpace(s)) list.Add(s!);
            }
            return list;
        }

        /// <summary>多字段别名取值：返回第一个非空数组（如 loaders 优先，退回 categories）。</summary>
        public static List<string> StrList(this JsonElement e, string[] names)
        {
            List<string>? pick = null;
            foreach (var n in names)
            {
                var l = e.StrList(n);
                if (l.Count > 0) { pick = l; break; }
            }
            return pick ?? new List<string>();
        }

        public static List<JsonElement> Arr(this JsonElement e, string name)
        {
            var list = new List<JsonElement>();
            var v = e.Prop(name);
            if (v == null || v.Value.ValueKind != JsonValueKind.Array) return list;
            foreach (var item in v.Value.EnumerateArray()) list.Add(item);
            return list;
        }

        public static JsonElement? Obj(this JsonElement e, string name)
        {
            var v = e.Prop(name);
            return v != null && v.Value.ValueKind == JsonValueKind.Object ? v : null;
        }

        public static string Raw(this JsonElement e) => e.GetRawText();
    }
}
