package com.eduoj.favorite.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.eduoj.favorite.entity.FavoriteEntity;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface FavoriteMapper extends BaseMapper<FavoriteEntity> {
}
