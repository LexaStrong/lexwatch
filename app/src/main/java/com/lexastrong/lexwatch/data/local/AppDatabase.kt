package com.lexastrong.lexwatch.data.local

import androidx.room.Database
import androidx.room.RoomDatabase
import com.lexastrong.lexwatch.data.local.dao.CustomListDao
import com.lexastrong.lexwatch.data.local.dao.DownloadDao
import com.lexastrong.lexwatch.data.local.dao.HiddenTitleDao
import com.lexastrong.lexwatch.data.local.dao.ReminderDao
import com.lexastrong.lexwatch.data.local.dao.TitleRatingDao
import com.lexastrong.lexwatch.data.local.dao.WatchLaterDao
import com.lexastrong.lexwatch.data.local.dao.IdMappingDao
import com.lexastrong.lexwatch.data.local.dao.LocalMediaDao
import com.lexastrong.lexwatch.data.local.dao.ProfileDao
import com.lexastrong.lexwatch.data.local.dao.WatchProgressDao
import com.lexastrong.lexwatch.data.local.entity.CustomListEntity
import com.lexastrong.lexwatch.data.local.entity.CustomListItemEntity
import com.lexastrong.lexwatch.data.local.entity.DownloadEntity
import com.lexastrong.lexwatch.data.local.entity.HiddenTitleEntity
import com.lexastrong.lexwatch.data.local.entity.IdMappingEntity
import com.lexastrong.lexwatch.data.local.entity.LocalMediaEntity
import com.lexastrong.lexwatch.data.local.entity.ProfileEntity
import com.lexastrong.lexwatch.data.local.entity.ReminderEntity
import com.lexastrong.lexwatch.data.local.entity.TitleRatingEntity
import com.lexastrong.lexwatch.data.local.entity.WatchLaterEntity
import com.lexastrong.lexwatch.data.local.entity.WatchProgressEntity

@Database(
    entities = [
        WatchLaterEntity::class,
        DownloadEntity::class,
        IdMappingEntity::class,
        WatchProgressEntity::class,
        HiddenTitleEntity::class,
        CustomListEntity::class,
        CustomListItemEntity::class,
        ProfileEntity::class,
        ReminderEntity::class,
        TitleRatingEntity::class,
        LocalMediaEntity::class
    ],
    version = 10,
    exportSchema = false
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun watchLaterDao(): WatchLaterDao
    abstract fun downloadDao(): DownloadDao
    abstract fun idMappingDao(): IdMappingDao
    abstract fun watchProgressDao(): WatchProgressDao
    abstract fun hiddenTitleDao(): HiddenTitleDao
    abstract fun customListDao(): CustomListDao
    abstract fun profileDao(): ProfileDao
    abstract fun reminderDao(): ReminderDao
    abstract fun ratingDao(): TitleRatingDao
    abstract fun localMediaDao(): LocalMediaDao
}
