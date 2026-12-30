package com.lexastrong.lexwatch.data.streaming

import com.lexastrong.lexwatch.domain.model.MediaIdentity
import com.lexastrong.lexwatch.domain.model.VideoServer

interface StreamProvider {
    val id: String
    val displayName: String
    val priority: Int
    val isEnabled: Boolean
    val isFallback: Boolean
        get() = false

    suspend fun resolve(identity: MediaIdentity): Result<List<VideoServer>>
}
