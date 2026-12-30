package com.lexastrong.lexwatch.di

import com.lexastrong.lexwatch.data.repository.AnimeRepositoryImpl
import com.lexastrong.lexwatch.data.repository.DownloadRepositoryImpl
import com.lexastrong.lexwatch.data.repository.WatchLaterRepositoryImpl
import com.lexastrong.lexwatch.data.repository.WatchProgressRepositoryImpl
import com.lexastrong.lexwatch.data.repository.CombinedSubtitleRepository
import com.lexastrong.lexwatch.domain.repository.SubtitleRepository
import com.lexastrong.lexwatch.data.extensions.ExtensionRepositoryImpl
import com.lexastrong.lexwatch.domain.repository.AnimeRepository
import com.lexastrong.lexwatch.domain.repository.DownloadRepository
import com.lexastrong.lexwatch.domain.repository.ExtensionRepository
import com.lexastrong.lexwatch.domain.repository.WatchLaterRepository
import com.lexastrong.lexwatch.domain.repository.WatchProgressRepository
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent

@Module
@InstallIn(SingletonComponent::class)
abstract class RepositoryModule {

    @Binds
    abstract fun bindAnimeRepository(
        animeRepositoryImpl: AnimeRepositoryImpl
    ): AnimeRepository

    @Binds
    abstract fun bindWatchLaterRepository(
        watchLaterRepositoryImpl: WatchLaterRepositoryImpl
    ): WatchLaterRepository

    @Binds
    abstract fun bindDownloadRepository(
        downloadRepositoryImpl: DownloadRepositoryImpl
    ): DownloadRepository

    @Binds
    abstract fun bindExtensionRepository(
        extensionRepositoryImpl: ExtensionRepositoryImpl
    ): ExtensionRepository

    @Binds
    abstract fun bindWatchProgressRepository(
        watchProgressRepositoryImpl: WatchProgressRepositoryImpl
    ): WatchProgressRepository

    @Binds
    abstract fun bindSubtitleRepository(
        combinedSubtitleRepository: CombinedSubtitleRepository
    ): SubtitleRepository
}
