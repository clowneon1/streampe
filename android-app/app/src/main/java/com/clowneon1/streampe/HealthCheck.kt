package com.clowneon1.streampe

import okhttp3.*
import java.io.IOException
import java.util.concurrent.TimeUnit

object HealthCheck {
    private val client = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.SECONDS)
        .build()

    fun check(baseUrl: String, callback: (Boolean, String) -> Unit) {
        val url = baseUrl.trimEnd('/') + "/health"
        val request = Request.Builder().url(url).build()
        client.newCall(request).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                callback(false, "Cannot reach server: ${e.message}")
            }
            override fun onResponse(call: Call, response: Response) {
                response.use { res ->
                    if (res.isSuccessful) {
                        // A router or any other web server also answers 200; only StreamPe counts.
                        val body = try { res.peekBody(64 * 1024).string() } catch (_: Exception) { "" }
                        if (ForwardingSafety.isStreamPeHealth(body)) {
                            callback(true, "OK")
                        } else {
                            callback(false, "Not a StreamPe server")
                        }
                    } else {
                        callback(false, "Server returned ${res.code}")
                    }
                }
            }
        })
    }
}
