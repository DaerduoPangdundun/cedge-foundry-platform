// Source vocabulary provides language-independent meanings. Measurement and
// object association remain the responsibility of the consuming projection.
export const cadAreaTerms={
  above_ground_total_area:["地上总面积","Above-ground total area"],
  above_ground_gross_floor_area:["地上总建筑面积","Above-ground gross floor area","Above ground gross floor area"],
  gross_floor_area:["总建筑面积","Gross floor area","GFA"],
  building_area:["建筑面积","Building area"],
  floor_area:["本层面积","楼层面积","Floor area"],
  net_floor_area:["净楼面面积","Net floor area","NFA"],
  total_area:["总面积","Total area"],
  area:["面积","Area"],
} as const;
export const cadSiteParkingCountTerms={
  parking_stalls:["PARKING","PARKING SPACES","PARKING STALLS","PARKING BAYS","停车位","机动车停车位","车位"],
} as const;
export const cadSiteParkingMarkingTerms={
  parking_markings:["C PARK","C PARKING","PARKING MARKINGS","PARKING STALLS","PARKING SPACES","PARKING BAYS","停车位","停车位标线","车位标线"],
} as const;
export const cadSiteContourLayerTerms={
  contour:["C TOPO","C TOPO CONTOUR","C TOPO CONTOURS","C TOPO MAJOR","C TOPO MINOR","C CONTOUR","C CONTOURS",
    "CONTOUR","CONTOURS","TOPOGRAPHIC CONTOURS","等高线","地形等高线","地形 等高线","测量 等高线"],
} as const;
export const cadSiteContourLabelTerms={
  contour_elevation:["CONTOUR ELEVATION","CONTOUR LEVEL","等高线标高","等高线高程"],
} as const;
export const cadSiteContourAnnotationLayerTerms={
  annotation:["C ANNO","C TOPO ANNO","C CONTOUR LABELS","CONTOUR LABELS","SURVEY ANNOTATIONS",
    "测量标注","测量 标注","地形标注","地形 标注","等高线标注","等高线 标注"],
} as const;
export const cadSitePlantingLayerTerms={
  planting:["L PLNT","L PLANT","L PLANTING","L TREE","L TREES","LANDSCAPE PLANTING","TREE SYMBOLS","TREE CANOPY",
    "种植","植物种植","园林 种植","园林种植","景观 种植","乔木","园林 乔木","景观 乔木","树冠","乔木树冠"],
} as const;
export const cadSiteBoundaryLayerTerms={
  parcel_boundary:["C PROP","C PROPERTY","C PROPERTY LINE","C PROP LINE","PROPERTY LINE","LOT BOUNDARY","PARCEL BOUNDARY",
    "用地红线","用地边界","宗地边界","地块边界","总平 用地红线"],
  building_footprint:["C BLDG","C BUILDING","C BLDG FOOTPRINT","A BLDG FOOTPRINT","A BUILDING FOOTPRINT","BUILDING FOOTPRINT",
    "建筑基底","建筑基底轮廓","建筑占地边界","总平 建筑基底"],
} as const;
export const cadSiteRoadEdgeLayerTerms={
  road_edges:["C ROAD","C ROAD EDGE","C ROAD EDGES","C ROADWAY EDGE","C RDWY EDGE","ROAD EDGE","ROAD EDGES","ROADWAY EDGES",
    "道路边线","道路边缘线","车行道边线","总平 道路边线"],
} as const;
export const cadFlangeDetailLayerTerms={
  part:["PART","M PART","FLANGE","FLANGE PART","机械 零件","零件","法兰","法兰轮廓"],
  pitch_circle:["CENTER","CENTRE","CENTERLINE","CENTRELINE","PCD","BCD","BOLT CIRCLE","PITCH CIRCLE","中心线","分度圆","螺栓孔分布圆"],
  leader:["DIM","DIMS","DIMENSION","DIMENSIONS","LEADER","LEADERS","标注","尺寸标注","引线"],
} as const;

export const cadGeometricToleranceTerms={
  position:['Position','True position','位置度','位置公差'],
  concentricity:['Concentricity','同心度'],
  symmetry:['Symmetry','对称度','對稱度'],
  parallelism:['Parallelism','平行度'],
  perpendicularity:['Perpendicularity','垂直度'],
  angularity:['Angularity','倾斜度','傾斜度'],
  cylindricity:['Cylindricity','圆柱度','圓柱度'],
  flatness:['Flatness','平面度'],
  circularity:['Circularity','Roundness','圆度','圓度'],
  straightness:['Straightness','直线度','直線度'],
  surface_profile:['Profile of a surface','Surface profile','面轮廓度','面輪廓度'],
  line_profile:['Profile of a line','Line profile','线轮廓度','線輪廓度'],
  circular_runout:['Circular runout','圆跳动','圓跳動'],
  total_runout:['Total runout','全跳动','全跳動'],
} as const;

export const cadStripFootingTerms=["Strip Footing","Continuous Footing","Wall Footing","条形基础","条基"] as const;
export const cadRaftFoundationTerms=["Raft Foundation","Mat Foundation","Mat Footing","Foundation Mat","筏板基础","筏板","筏基"] as const;
export type CadOutlineFoundationFamily="strip_footing"|"raft_foundation";

export const cadLinearDimensionTerms={
  strip_footing_thickness:["Strip footing thickness","Continuous footing thickness","Wall footing thickness","条形基础厚度","条基厚度"],
  raft_foundation_thickness:["Raft foundation thickness","Mat foundation thickness","Mat footing thickness","Foundation mat thickness","筏板基础厚度","筏板厚度","筏基厚度"],
  wall_thickness:["墙厚","墙体厚度","Wall thickness"],
  wall_height:["墙高","墙体高度","Wall height"],
  slab_thickness:["板厚","楼板厚度","Slab thickness","Floor slab thickness"],
  beam_width:["梁宽","梁宽度","梁截面宽度","Beam width","Beam section width"],
  beam_depth:["梁高","梁高度","梁截面高度","Beam depth","Beam height","Beam section depth","Beam section height"],
  column_width:["柱宽","柱截面宽度","Column width"],
  column_depth:["柱截面深度","柱截面高度","Column depth","Column section depth"],
  cable_tray_width:["桥架宽度","电缆桥架宽度","Cable tray width"],
  cable_tray_depth:["桥架高度","电缆桥架高度","桥架侧高","电缆桥架侧高","Cable tray depth","Cable tray height","Cable tray side height"],
} as const;

export const cadMarkedDimensionShortTerms:Readonly<Record<string,Readonly<Record<string,string>>>>={
  strip_footing:{T:"strip_footing_thickness",THK:"strip_footing_thickness","THK.":"strip_footing_thickness",
    THICKNESS:"strip_footing_thickness",厚度:"strip_footing_thickness",厚:"strip_footing_thickness"},
  raft_foundation:{T:"raft_foundation_thickness",THK:"raft_foundation_thickness","THK.":"raft_foundation_thickness",
    THICKNESS:"raft_foundation_thickness",厚度:"raft_foundation_thickness",厚:"raft_foundation_thickness"},
  wall:{H:"wall_height",HT:"wall_height","HT.":"wall_height",T:"wall_thickness",THK:"wall_thickness","THK.":"wall_thickness"},
  slab:{T:"slab_thickness",THK:"slab_thickness","THK.":"slab_thickness"},
  beam:{W:"beam_width",WIDTH:"beam_width","SECTION WIDTH":"beam_width",宽:"beam_width",宽度:"beam_width",
    D:"beam_depth",DEPTH:"beam_depth",H:"beam_depth",HEIGHT:"beam_depth","SECTION DEPTH":"beam_depth","SECTION HEIGHT":"beam_depth",
    深:"beam_depth",深度:"beam_depth",高:"beam_depth",高度:"beam_depth"},
  column:{W:"column_width",D:"column_depth"},
  cable_tray:{W:"cable_tray_width",WIDTH:"cable_tray_width",宽:"cable_tray_width",宽度:"cable_tray_width",
    D:"cable_tray_depth",DEPTH:"cable_tray_depth",H:"cable_tray_depth",HEIGHT:"cable_tray_depth",
    "SIDE HEIGHT":"cable_tray_depth",深:"cable_tray_depth",深度:"cable_tray_depth",高:"cable_tray_depth",高度:"cable_tray_depth",侧高:"cable_tray_depth"},
};

export const cadPairedDimensionTerms={
  beam_section_size:["梁截面","梁截面尺寸","Beam size","Beam section","Beam section size","Beam section dimensions"],
  column_section_size:["柱截面","柱截面尺寸","Column size","Column section","Column section size"],
  door_opening_size:["门洞尺寸","Door opening size","Door opening dimensions"],
  window_opening_size:["窗洞尺寸","Window opening size","Window opening dimensions"],
  cable_tray_size:["桥架尺寸","桥架截面","桥架规格","电缆桥架尺寸","电缆桥架规格","Cable tray size","Cable tray section","Cable tray section size","Cable tray dimensions"],
} as const;

export const cadDimensionAxisTerms={
  width:["宽","宽度","W","Width"],
  height:["高","高度","H","Height"],
  depth:["深","深度","D","Depth"],
} as const;

export const cadDimensionMarkFamilies:Readonly<Record<string,string>>={
  ...Object.fromEntries(cadStripFootingTerms.map(term=>[term.toUpperCase(),"strip_footing"])),
  ...Object.fromEntries(cadRaftFoundationTerms.map(term=>[term.toUpperCase(),"raft_foundation"])),
  WALL:"wall",墙:"wall",墙体:"wall",SLAB:"slab","FLOOR SLAB":"slab",板:"slab",楼板:"slab",
  BEAM:"beam","RC BEAM":"beam","CONCRETE BEAM":"beam","REINFORCED CONCRETE BEAM":"beam",梁:"beam",COLUMN:"column",柱:"column",DOOR:"door","DOOR OPENING":"door",门:"door",门洞:"door",
  WINDOW:"window","WINDOW OPENING":"window",窗:"window",窗洞:"window",
  "CABLE TRAY":"cable_tray","CABLE LADDER":"cable_tray","LADDER TRAY":"cable_tray",
  桥架:"cable_tray",电缆桥架:"cable_tray",电缆梯架:"cable_tray",梯式桥架:"cable_tray",
};

export const cadCableSpecificationTerms=["电缆","电缆规格","Cable","Cable size","Cable specification"] as const;
export const cadBuswayTerms=["BUSWAY","FEEDER BUSWAY","PLUG IN BUSWAY","BUS BAR TRUNKING","BUSBAR TRUNKING",
  "BUSBAR TRUNKING SYSTEM","BUS DUCT","BUSDUCT","母线槽","封闭母线槽","密集型母线槽","插接式母线槽","母线干线",
  "母線槽","封閉母線槽","母線幹線"] as const;
export const cadBuswayAccessoryTerms={
  busway_tap_off_box:["BUSWAY TAP OFF BOX","BUSWAY TAP OFF UNIT","BUSBAR TAP OFF BOX","TAP OFF BOX","TAP OFF UNIT",
    "PLUG IN TAP OFF UNIT","母线槽插接箱","母线插接箱","插接箱","分接箱","母線槽插接箱"],
  busway_end_feed:["BUSWAY END FEED BOX","BUSWAY END FEED UNIT","BUSBAR END FEED UNIT","END FEED BOX","END FEED UNIT",
    "母线槽始端箱","始端箱","始端进线箱","母線槽始端箱"],
  busway_center_feed:["BUSWAY CENTER FEED UNIT","BUSWAY CENTRE FEED UNIT","CENTER FEED UNIT","CENTRE FEED UNIT",
    "母线槽中间进线箱","中间进线箱","母線槽中間進線箱"],
  busway_end_cap:["BUSWAY END CAP","BUSWAY END COVER","BUSWAY END CLOSURE","BUSBAR END CAP","RUN END COVER","END CLOSURE",
    "母线槽末端封盖","母线槽终端封盖","终端封盖","母線槽末端封蓋"],
  busway_elbow:["BUSWAY ELBOW","BUS DUCT ELBOW","BUSBAR TRUNKING ELBOW","母线槽弯头","母線槽彎頭"],
  busway_tee:["BUSWAY TEE","BUS DUCT TEE","BUSBAR TRUNKING TEE","母线槽三通","母線槽三通"],
  busway_expansion_joint:["BUSWAY EXPANSION JOINT","BUSBAR TRUNKING EXPANSION JOINT","母线槽伸缩节","母线槽膨胀节","母線槽伸縮節"],
} as const;
export const cadElectricalRouteTerms={
  busway:cadBuswayTerms,
  cable_tray:["CABLE TRAY","CABLETRAY","TRAY","CABLE LADDER","LADDER TRAY","LADDER CABLE TRAY","LADDER TYPE CABLE TRAY",
    "电缆桥架","桥架","电缆梯架","梯式桥架"],
  conduit:["CONDUIT","ELECTRICAL CONDUIT","EMT","EMT CONDUIT","ELECTRICAL METALLIC TUBING",
    "RMC","RIGID METAL CONDUIT","RNC","RIGID NONMETALLIC CONDUIT","FLEXIBLE METAL CONDUIT","电线管","电气导管","穿线管","电气线管"],
  cable_trunking:["TRUNKING","CABLE TRUNKING","ELECTRICAL TRUNKING","WIREWAY","METAL WIREWAY","线槽","电缆线槽","电气线槽"],
  electrical_duct_bank:["DUCT BANK","DUCTBANK","CABLE DUCT BANK","ELECTRICAL DUCT BANK","电缆排管","电力排管"],
  cable:["CABLE","电缆"],
} as const;
export const cadBuildingRouteTerms={
  wall:["WALL","WALLS","墙","墙体"],
  rectangular_beam:["RECTANGULAR BEAM","RECTANGULARBEAM","RECTANGULAR RC BEAM",
    "RECTANGULAR CONCRETE BEAM","RECTANGULAR REINFORCED CONCRETE BEAM","RC BEAM RECT","矩形梁","矩形混凝土梁","矩形钢筋混凝土梁"],
} as const;
export const cadPipeSpecificationTerms=["管道","管道规格","管径","Pipe","Pipe size","Pipe specification"] as const;
export const cadPlumbingPipeSpecificationTerms={
  domestic_cold_water:["Domestic cold water pipe","Potable cold water pipe","Cold water service pipe","Domestic cold water supply pipe","生活冷水管","生活给水管"],
  domestic_hot_water:["Domestic hot water pipe","Domestic hot water supply pipe","Potable hot water pipe","生活热水管"],
  domestic_hot_water_return:["Domestic hot water return pipe","Domestic hot water recirculation pipe","Hot water recirculation pipe","生活热水回水管"],
  sanitary_drain:["Sanitary drain pipe","Sanitary drainage pipe","Sanitary waste pipe","Soil pipe","Soil and waste pipe","污废水管","污水管","废水管"],
  plumbing_vent:["Plumbing vent pipe","Sanitary vent","Sanitary vent pipe","Sanitary vent stack","Plumbing vent stack","排水通气管"],
  storm_drain:["Storm drain pipe","Rainwater pipe","Stormwater drain pipe","Roof drain pipe","雨水管"],
  reclaimed_water:["Reclaimed water pipe","Reclaimed water supply pipe","Recycled water supply pipe","中水管","再生水管"],
} as const;
export const cadFirePipeSpecificationTerms={
  sprinkler_pipe:["Fire sprinkler pipe","Sprinkler pipe","喷淋管","喷淋管道","自动喷水灭火管"],
  fire_hydrant_pipe:["Fire hydrant pipe","消火栓管","消火栓管道"],
  fire_standpipe:["Fire standpipe","Fire standpipe pipe","消防立管"],
  fire_water_supply:["Fire water main","Fire water supply pipe","消防给水管","消防给水管道"],
} as const;
export const cadQualifiedPipeTerms={...cadFirePipeSpecificationTerms,...cadPlumbingPipeSpecificationTerms};
export const cadPlumbingRouteTerms={
  ...cadQualifiedPipeTerms,
  domestic_cold_water:[...cadPlumbingPipeSpecificationTerms.domestic_cold_water,"COLD WATER SERVICE"],
  domestic_hot_water:[...cadPlumbingPipeSpecificationTerms.domestic_hot_water,"DOMESTIC HOT WATER SUPPLY"],
  domestic_hot_water_return:[...cadPlumbingPipeSpecificationTerms.domestic_hot_water_return,
    "DOMESTIC HOT WATER RECIRCULATION","HOT WATER RECIRCULATION","HOT WATER CIRCULATION","DHW RECIRCULATION"],
  sanitary_drain:[...cadPlumbingPipeSpecificationTerms.sanitary_drain,"SANITARY WASTE","SOIL STACK"],
  plumbing_vent:[...cadPlumbingPipeSpecificationTerms.plumbing_vent,"VENT STACK"],
  storm_drain:[...cadPlumbingPipeSpecificationTerms.storm_drain,"STORMWATER","STORMWATER DRAIN"],
  reclaimed_water:[...cadPlumbingPipeSpecificationTerms.reclaimed_water,"RECYCLED WATER SUPPLY","RECLAIMED WATER SUPPLY"],
} as const;
export const cadSprinklerTypeTerms={
  sprinkler_pendent:["PENDENT SPRINKLER","PENDENT SPRINKLER HEAD","下垂型喷头","下垂式喷头"],
  sprinkler_upright:["UPRIGHT SPRINKLER","UPRIGHT SPRINKLER HEAD","直立型喷头","直立式喷头"],
  sprinkler_sidewall:["SIDEWALL SPRINKLER","SIDEWALL SPRINKLER HEAD","HORIZONTAL SIDEWALL SPRINKLER","VERTICAL SIDEWALL SPRINKLER","边墙型喷头","边墙式喷头"],
  sprinkler_concealed:["CONCEALED SPRINKLER","CONCEALED SPRINKLER HEAD","隐蔽型喷头","隐蔽式喷头"],
  sprinkler_concealed_pendent:["CONCEALED PENDENT SPRINKLER","CONCEALED PENDENT SPRINKLER HEAD","隐蔽式下垂型喷头"],
  sprinkler_concealed_sidewall:["CONCEALED SIDEWALL SPRINKLER","CONCEALED HORIZONTAL SIDEWALL SPRINKLER","隐蔽式边墙型喷头"],
} as const;
export const cadFireSymbolTerms={
  sprinkler_head:["SPRINKLER","SPRINKLER HEAD","FIRE SPRINKLER HEAD","喷头","喷淋喷头",...Object.values(cadSprinklerTypeTerms).flat()],
  fire_hydrant_cabinet:["FIRE HYDRANT CABINET","消火栓箱"],
  fire_hose_cabinet:["FIRE HOSE CABINET","消防水带箱"],
  portable_fire_extinguisher:["PORTABLE FIRE EXTINGUISHER","FIRE EXTINGUISHER","手提式灭火器","便携式灭火器","灭火器"],
  fire_extinguisher_cabinet:["FIRE EXTINGUISHER CABINET","灭火器箱"],
  fire_hose_reel:["FIRE HOSE REEL","HOSE REEL","消防软管卷盘","消防水喉"],
  outdoor_fire_hydrant:["OUTDOOR FIRE HYDRANT","YARD HYDRANT","室外消火栓","室外消防栓"],
  fire_department_connection:["FIRE DEPARTMENT CONNECTION","FIRE BRIGADE INLET","SIAMESE CONNECTION","消防水泵接合器","水泵接合器"],
  fire_landing_valve:["FIRE LANDING VALVE","LANDING VALVE","消防立管阀","消防立管出水阀"],
  sprinkler_alarm_valve:["SPRINKLER ALARM VALVE","WET ALARM VALVE","喷淋报警阀","湿式报警阀"],
  sprinkler_flow_switch:["SPRINKLER FLOW SWITCH","WATERFLOW SWITCH","喷淋水流开关","水流指示器"],
  sprinkler_test_and_drain_valve:["SPRINKLER TEST AND DRAIN VALVE","TEST AND DRAIN VALVE","喷淋试验排水阀","试验排水阀"],
  inspector_test_connection:["INSPECTOR TEST CONNECTION","INSPECTOR'S TEST CONNECTION","INSPECTORS TEST CONNECTION","末端试水装置"],
  sprinkler_dry_pipe_valve:["DRY PIPE VALVE","DRY SPRINKLER ALARM VALVE","干式报警阀"],
  sprinkler_deluge_valve:["DELUGE VALVE","SPRINKLER DELUGE VALVE","雨淋报警阀","雨淋阀"],
} as const;
export const cadFirePumpTerms={
  fire_pump:["FIRE PUMP","FIRE WATER PUMP","DUTY FIRE PUMP","STANDBY FIRE PUMP","消防泵","消防水泵","消防主泵"],
  jockey_pump:["JOCKEY PUMP","FIRE JOCKEY PUMP","PRESSURE MAINTENANCE PUMP","消防稳压泵","稳压泵"],
  fire_pump_controller:["FIRE PUMP CONTROLLER","FIRE PUMP CONTROL PANEL","消防泵控制柜","消防水泵控制柜"],
} as const;
export const cadFireAlarmSymbolTerms={
  smoke_detector:["SMOKE DETECTOR","PHOTOELECTRIC SMOKE DETECTOR","OPTICAL SMOKE DETECTOR","烟感探测器","感烟探测器","感烟火灾探测器"],
  heat_detector:["HEAT DETECTOR","FIXED TEMPERATURE HEAT DETECTOR","RATE OF RISE HEAT DETECTOR","温感探测器","感温探测器","感温火灾探测器"],
  manual_fire_alarm_call_point:["MANUAL CALL POINT","MANUAL FIRE ALARM CALL POINT","FIRE ALARM PULL STATION","BREAK GLASS CALL POINT","手动火灾报警按钮","手动报警按钮"],
  fire_alarm_control_panel:["FIRE ALARM CONTROL PANEL","FIRE ALARM CONTROL UNIT","火灾报警控制器","消防报警控制器"],
  fire_alarm_sounder:["FIRE ALARM SOUNDER","FIRE ALARM HORN","火灾声警报器","消防声报警器"],
  fire_alarm_horn_strobe:["FIRE ALARM HORN STROBE","FIRE ALARM SOUNDER STROBE","FIRE ALARM SOUNDER BEACON","火灾声光警报器","消防声光报警器"],
} as const;
export const cadElectricalSymbolTerms={
  distribution_panel:["PANELBOARD","DISTRIBUTION BOARD","DISTRIBUTION PANEL","配电箱","配电盘"],
  power_receptacle:["POWER RECEPTACLE","DUPLEX RECEPTACLE","POWER OUTLET","SOCKET OUTLET","电源插座","双联插座"],
  lighting_fixture:["LIGHTING FIXTURE","LUMINAIRE","CEILING LIGHT","灯具","吸顶灯"],
  junction_box:["JUNCTION BOX","ELECTRICAL JUNCTION BOX","接线盒","电气接线盒"],
  data_outlet:["DATA OUTLET","NETWORK OUTLET","网络插座","信息插座"],
  exit_sign:["EXIT SIGN","EXIT LIGHT","安全出口标志灯","安全出口指示灯"],
  emergency_luminaire:["EMERGENCY LUMINAIRE","EMERGENCY LIGHTING FIXTURE","应急照明灯具","应急照明灯"],
  lighting_switch:["LIGHT SWITCH","WALL LIGHT SWITCH","LIGHTING SWITCH","照明开关","灯具开关"],
  occupancy_sensor:["OCCUPANCY SENSOR","PIR OCCUPANCY SENSOR","人体感应开关","人员存在传感器"],
} as const;
export const cadLowVoltageSymbolTerms={
  cctv_camera:["CCTV CAMERA","IP CCTV CAMERA","VIDEO SURVEILLANCE CAMERA","监控摄像机","视频监控摄像机"],
  wireless_access_point:["WIRELESS ACCESS POINT","WI FI ACCESS POINT","WLAN ACCESS POINT","无线接入点","无线网络接入点"],
  access_control_reader:["ACCESS CONTROL READER","ACCESS CONTROL CARD READER","DOOR ACCESS CARD READER","门禁读卡器"],
  door_intercom_station:["DOOR INTERCOM STATION","DOOR ENTRY INTERCOM","VIDEO DOOR STATION","门口对讲机","可视门口机"],
  public_address_speaker:["PUBLIC ADDRESS SPEAKER","PA SPEAKER","PUBLIC ADDRESS LOUDSPEAKER","公共广播扬声器","公共广播音箱"],
  electric_door_strike:["ELECTRIC DOOR STRIKE","ELECTRIC STRIKE","门禁电锁扣","电锁扣"],
  electromagnetic_door_lock:["ELECTROMAGNETIC DOOR LOCK","ELECTROMAGNETIC LOCK","MAGNETIC DOOR LOCK","门禁电磁锁","电磁门锁"],
} as const;
export const cadElectricalProtectionTerms={
  miniature_circuit_breaker:["MINIATURE CIRCUIT BREAKER","小型断路器","微型断路器"],
  molded_case_circuit_breaker:["MOLDED CASE CIRCUIT BREAKER","MOULDED CASE CIRCUIT BREAKER","塑壳断路器","塑料外壳式断路器"],
  air_circuit_breaker:["AIR CIRCUIT BREAKER","空气断路器","框架式断路器","万能式断路器"],
  vacuum_circuit_breaker:["VACUUM CIRCUIT BREAKER","真空断路器"],
  residual_current_device:["RESIDUAL CURRENT DEVICE","剩余电流保护器","漏电保护器","剩余电流断路器","漏电断路器"],
  residual_current_breaker_without_overcurrent:["RESIDUAL CURRENT CIRCUIT BREAKER WITHOUT OVERCURRENT PROTECTION",
    "RESIDUAL CURRENT OPERATED CIRCUIT BREAKER WITHOUT INTEGRAL OVERCURRENT PROTECTION","不带过电流保护的剩余电流断路器"],
  residual_current_breaker_with_overcurrent:["RESIDUAL CURRENT CIRCUIT BREAKER WITH OVERCURRENT PROTECTION",
    "RESIDUAL CURRENT OPERATED CIRCUIT BREAKER WITH INTEGRAL OVERCURRENT PROTECTION","带过电流保护的剩余电流断路器"],
  surge_protective_device:["SURGE PROTECTIVE DEVICE","SURGE PROTECTION DEVICE","电涌保护器","浪涌保护器"],
} as const;
export const cadElectricalPowerEquipmentTerms={
  ...cadElectricalProtectionTerms,
  electricity_meter:["ELECTRICITY METER","ELECTRICAL ENERGY METER","KWH METER","电能表","电度表","用电计量表"],
  disconnect_switch:["DISCONNECT SWITCH","ISOLATING SWITCH","隔离开关"],
  circuit_breaker:["CIRCUIT BREAKER","断路器"],
  power_transformer:["POWER TRANSFORMER","DISTRIBUTION TRANSFORMER","电力变压器","配电变压器"],
  automatic_transfer_switch:["AUTOMATIC TRANSFER SWITCH","自动转换开关","自动切换开关"],
  manual_transfer_switch:["MANUAL TRANSFER SWITCH","手动转换开关","手动切换开关"],
  uninterruptible_power_supply:["UNINTERRUPTIBLE POWER SUPPLY","不间断电源"],
  low_voltage_switchgear:["LOW VOLTAGE SWITCHGEAR","LV SWITCHGEAR","低压开关柜"],
  medium_voltage_switchgear:["MEDIUM VOLTAGE SWITCHGEAR","MV SWITCHGEAR","中压开关柜"],
  motor_control_center:["MOTOR CONTROL CENTER","MOTOR CONTROL CENTRE","电动机控制中心","电机控制中心"],
  variable_frequency_drive:["VARIABLE FREQUENCY DRIVE","ADJUSTABLE FREQUENCY DRIVE","变频器"],
  standby_generator:["STANDBY GENERATOR","STANDBY GENERATOR SET","备用发电机","备用发电机组"],
} as const;
export const cadHvacAirTerminalTerms={
  supply_diffuser:["SUPPLY DIFFUSER","SUPPLY AIR DIFFUSER","送风散流器","送风散流风口"],
  return_grille:["RETURN GRILLE","RETURN AIR GRILLE","回风格栅","回风百叶","格栅回风口"],
  exhaust_grille:["EXHAUST GRILLE","EXHAUST AIR GRILLE","EXTRACT AIR GRILLE","排风格栅","排风百叶","格栅排风口"],
  transfer_grille:["TRANSFER GRILLE","TRANSFER AIR GRILLE","AIR TRANSFER GRILLE","过流风口","转移风口","过流格栅"],
  outside_air_intake_louver:["OUTSIDE AIR INTAKE LOUVER","OUTSIDE AIR INTAKE LOUVRE","OUTDOOR AIR INTAKE LOUVER",
    "FRESH AIR INTAKE LOUVER","FRESH AIR INTAKE LOUVRE","新风进风百叶","室外新风百叶"],
  exhaust_air_louver:["EXHAUST AIR LOUVER","EXHAUST AIR LOUVRE","EXTRACT AIR LOUVER","EXTRACT AIR LOUVRE","排风百叶窗"],
} as const;
export const cadHvacPlanDuctLayerTerms={
  supply:["DUCT SUPP","DUCT SA","DUCT SUPPLY","SUPPLY DUCT","SUPPLY DUCTWORK","送风管","送风风管"],
  return:["DUCT RETN","DUCT RA","DUCT RETURN","RETURN DUCT","RETURN DUCTWORK","回风管","回风风管"],
  exhaust:["DUCT EXH","DUCT EA","DUCT EXHAUST","EXHAUST DUCT","EXTRACT DUCT","EXHAUST DUCTWORK","排风管","排风风管"],
} as const;
export const cadHvacPlanOutletLayerTerms={
  ...cadHvacAirTerminalTerms,
  diffuser:["DIFF","DIFFUSER","DIFFUSERS","散流器","散流器布置"],
  supply_outlet:["SUPPLY AIR OUTLET","SUPPLY OUTLET","送风口"],
  return_inlet:["RETURN AIR INLET","RETURN INLET","回风口"],
  exhaust_inlet:["EXHAUST AIR INLET","EXTRACT AIR INLET","排风口"],
  air_terminal:["AIR TERMINAL","AIR TERMINALS","AIR DEVICE","AIR DEVICES","风口","风口布置"],
} as const;
export const cadHvacDamperTerms={
  fire_damper:["FIRE DAMPER","防火阀"],
  smoke_damper:["SMOKE DAMPER","烟气控制风阀"],
  fire_smoke_damper:["FIRE SMOKE DAMPER","COMBINATION FIRE SMOKE DAMPER","FIRE AND SMOKE DAMPER","防烟防火组合阀"],
  smoke_exhaust_fire_damper:["SMOKE EXHAUST FIRE DAMPER","排烟防火阀"],
  volume_damper:["VOLUME CONTROL DAMPER","BALANCING DAMPER","风量调节阀","风量平衡阀"],
  backdraft_damper:["BACKDRAFT DAMPER","BACK DRAFT DAMPER","NON RETURN DAMPER","止回风阀","防倒流风阀"],
} as const;
export const cadHvacTerminalUnitTerms={
  vav_box:["VAV BOX","VARIABLE AIR VOLUME BOX","变风量箱","变风量末端装置"],
  cav_box:["CAV BOX","CONSTANT AIR VOLUME BOX","CONSTANT AIR VOLUME TERMINAL UNIT","定风量箱","定风量末端装置"],
} as const;
export const cadHvacEquipmentTerms={
  air_handling_unit:["AIR HANDLING UNIT","AIR HANDLER","组合式空调机组","空气处理机组"],
  fan_coil_unit:["FAN COIL UNIT","风机盘管","风机盘管机组"],
  rooftop_unit:["ROOFTOP UNIT","PACKAGED ROOFTOP UNIT","ROOFTOP AIR CONDITIONING UNIT","屋顶式空调机组","屋顶式成套空调机组"],
  energy_recovery_ventilator:["ENERGY RECOVERY VENTILATOR","ENERGY RECOVERY VENTILATION UNIT","全热回收通风机","能量回收通风机"],
  heat_recovery_ventilator:["HEAT RECOVERY VENTILATOR","HEAT RECOVERY VENTILATION UNIT","热回收通风机"],
} as const;
export const cadHvacEquipmentLayerTerms={
  vav_box:["VAV","VAV BOXES","变风量箱布置"],
  cav_box:["CAV","CAV BOXES","CONSTANT AIR VOLUME BOXES","CONSTANT AIR VOLUME TERMINAL UNITS","定风量箱布置"],
  air_handling_unit:["AHU","AHUS","AIR HANDLING UNITS","空气处理机组布置"],
  fan_coil_unit:["FCU","FCUS","FAN COIL UNITS","风机盘管布置"],
  rooftop_unit:["RTU","RTUS","ROOFTOP UNITS","PACKAGED ROOFTOP UNITS","屋顶式空调机组布置"],
  energy_recovery_ventilator:["ERV","ERVS","ENERGY RECOVERY VENTILATORS","ENERGY RECOVERY VENTILATION UNITS","全热回收通风机布置"],
  heat_recovery_ventilator:["HRV","HRVS","HEAT RECOVERY VENTILATORS","HEAT RECOVERY VENTILATION UNITS","热回收通风机布置"],
} as const;
export const cadPlumbingSymbolTerms={
  water_closet:["WATER CLOSET","TOILET FIXTURE","坐便器","大便器"],
  lavatory_basin:["LAVATORY BASIN","LAVATORY SINK","WASH BASIN","WASHBASIN","洗面盆","洗手盆"],
  kitchen_sink:["KITCHEN SINK","厨房洗涤盆","厨房水槽"],
  bidet:["BIDET","净身盆","妇洗器"],
  bathtub:["BATHTUB","BATH TUB","浴缸"],
  shower_fixture:["SHOWER FIXTURE","淋浴器"],
  shower_tray:["SHOWER TRAY","SHOWER BASE","淋浴底盘"],
  washing_machine:["WASHING MACHINE","CLOTHES WASHER","洗衣机"],
  floor_drain:["FLOOR DRAIN","TRAPPED FLOOR DRAIN","地漏","水封地漏"],
  roof_drain:["ROOF DRAIN","ROOF RAINWATER OUTLET","雨水斗","屋面雨水斗"],
  pipe_cleanout:["PIPE CLEANOUT","CLEANOUT","管道清扫口","清扫口"],
  water_meter:["WATER METER","水表","给水水表"],
} as const;
export const cadPlumbingValveTerms={
  ball_valve:["BALL VALVE","球阀"],
  gate_valve:["GATE VALVE","闸阀"],
  check_valve:["CHECK VALVE","NON RETURN VALVE","止回阀","逆止阀"],
  butterfly_valve:["BUTTERFLY VALVE","蝶阀"],
  pressure_reducing_valve:["PRESSURE REDUCING VALVE","减压阀","给水减压阀"],
  pressure_relief_valve:["PRESSURE RELIEF VALVE","WATER PRESSURE RELIEF VALVE","泄压阀","给水泄压阀"],
  air_release_valve:["AIR RELEASE VALVE","AUTOMATIC AIR RELEASE VALVE","AUTOMATIC AIR VENT VALVE","排气阀","自动排气阀"],
  thermostatic_mixing_valve:["THERMOSTATIC MIXING VALVE","恒温混水阀","恒温混合阀"],
  balancing_valve:["BALANCING VALVE","FLOW BALANCING VALVE","平衡阀","流量平衡阀"],
} as const;
export const cadPlumbingEquipmentTerms={
  backflow_preventer:["BACKFLOW PREVENTER","倒流防止器"],
  domestic_hot_water_recirc_pump:["DOMESTIC HOT WATER RECIRCULATION PUMP","DHW RECIRCULATION PUMP","生活热水循环泵","生活热水回水泵"],
  domestic_water_booster_set:["DOMESTIC WATER BOOSTER SET","DOMESTIC WATER BOOSTER PUMP SET","生活给水增压泵组","生活给水加压泵组"],
  domestic_water_heater:["DOMESTIC WATER HEATER","DOMESTIC HOT WATER HEATER","生活热水器"],
  sewage_ejector_pump:["SEWAGE EJECTOR PUMP","SEWAGE LIFT PUMP","污水提升泵"],
  sump_pump:["SUMP PUMP","集水坑排水泵","集水井排水泵"],
} as const;
export const cadPlumbingFittingTerms={
  wye_strainer:["WYE STRAINER","Y STRAINER","Y TYPE STRAINER","Y型过滤器"],
  sanitary_wye:["SANITARY WYE","SANITARY WYE FITTING","排水斜三通"],
  pipe_elbow:["PIPE ELBOW","管道弯头","弯头"],
  pipe_tee:["PIPE TEE","管道三通","三通"],
  pipe_reducer:["PIPE REDUCER","管道异径接头","异径管"],
  pipe_flange:["PIPE FLANGE","WELD NECK PIPE FLANGE","SLIP ON PIPE FLANGE","管道法兰","管法兰"],
  pipe_union:["PIPE UNION","THREADED PIPE UNION","活接头","管道活接"],
  pipe_coupling:["PIPE COUPLING","PIPE COUPLER","管箍","管道直通接头"],
  pipe_end_cap:["PIPE END CAP","PIPE CAP","管帽","管道端盖"],
  pipe_cross:["PIPE CROSS","FOUR WAY PIPE CROSS","管道四通","四通管件"],
} as const;
export const cadStructuralSymbolTerms={
  rectangular_column:["RECTANGULAR COLUMN","RECTANGULAR CONCRETE COLUMN","RECTANGULAR RC COLUMN","RECTANGULAR REINFORCED CONCRETE COLUMN","矩形柱","矩形混凝土柱"],
  circular_column:["CIRCULAR COLUMN","ROUND COLUMN","CIRCULAR CONCRETE COLUMN","ROUND CONCRETE COLUMN","CIRCULAR RC COLUMN","圆柱","圆形柱"],
  isolated_footing:["ISOLATED FOOTING","PAD FOOTING","ISOLATED SPREAD FOOTING","独立基础","柱下独立基础"],
  pile_cap:["PILE CAP","桩承台","桩基承台"],
  foundation_pile:["FOUNDATION PILE","BORED PILE","DRIVEN PILE","PRECAST PILE","PHC PILE","BORED CAST IN PLACE PILE","DRILLED SHAFT","桩基单桩","基础桩","灌注桩","预制桩","PHC管桩"],
} as const;

export const cadOpeningAttributeTerms={
  door:["DOOR MARK","DOOR NUMBER","DOOR NO","DOOR ID","门编号","门洞编号"],
  window:["WINDOW MARK","WINDOW NUMBER","WINDOW NO","WINDOW ID","窗编号","窗洞编号"],
  width:["OPENING WIDTH","ROUGH OPENING WIDTH","洞口宽度","洞口宽","预留洞口宽度"],
  height:["OPENING HEIGHT","ROUGH OPENING HEIGHT","洞口高度","洞口高","预留洞口高度"],
  shape:["OPENING SHAPE","洞口形状","洞口形式"],
} as const;

export const cadSectionShapeTerms={
  rectangular:["RECTANGULAR","RECTANGLE","矩形"],
  square:["SQUARE","正方形"],
  circular:["CIRCULAR","ROUND","圆形"],
} as const;

export const cadSectionConstructionTerms={
  solid:["SOLID","实心"],
  hollow:["HOLLOW","空心"],
} as const;

export const cadSectionProfileTerms={
  uniform:["UNIFORM","PRISMATIC","CONSTANT CROSS SECTION","CONSTANT SECTION","等截面"],
  rectangularUniformThickness:["RECTANGULAR UNIFORM THICKNESS","SOLID RECTANGULAR UNIFORM THICKNESS","矩形等厚","等厚矩形"],
} as const;
export const cadColumnAttributeTerms={
  width:["SECTION WIDTH","COLUMN WIDTH","柱截面宽度","柱宽"],
  sectionDepth:["SECTION DEPTH","COLUMN DEPTH","柱截面进深","柱截面深度"],
  rise:["COLUMN HEIGHT","COLUMN RISE","柱高","柱竖向高度"],
  profile:["SECTION PROFILE","SECTION PROFILE TYPE","截面形式","截面类型"],
  construction:["SECTION CONSTRUCTION","SECTION SOLIDITY","截面构造","截面实空类型"],
  outerDiameter:["SECTION OUTER DIAMETER","COLUMN OUTER DIAMETER","柱截面外径","柱外径"],
  diameter:["SECTION DIAMETER","COLUMN DIAMETER","柱截面直径","柱径"],
  innerDiameter:["SECTION INNER DIAMETER","COLUMN INNER DIAMETER","柱截面内径","柱内径"],
} as const;
export const cadFoundationAttributeTerms={
  common:{
    mark:["FOUNDATION MARK","FOUNDATION TYPE MARK","基础编号"],
    profile:["FOUNDATION PROFILE","基础截面形式","基础形状"],
    planLength:["FOUNDATION PLAN LENGTH","基础平面长度","基础长"],
    planWidth:["FOUNDATION PLAN WIDTH","基础平面宽度","基础宽"],
    thickness:["FOUNDATION THICKNESS","基础厚度"],
  },
  isolated_footing:{
    mark:["FOOTING MARK","FOOTING ID","PAD FOOTING MARK","独立基础编号"],
    profile:["FOOTING PROFILE","独立基础形状"],
    planLength:["FOOTING LENGTH","独立基础长度"],
    planWidth:["FOOTING WIDTH","独立基础宽度"],
    thickness:["FOOTING THICKNESS","独立基础厚度"],
  },
  pile_cap:{
    mark:["PILE CAP MARK","PILE CAP ID","承台编号","桩承台编号"],
    profile:["PILE CAP PROFILE","承台截面形式","承台形状"],
    planLength:["PILE CAP LENGTH","承台长度","承台长"],
    planWidth:["PILE CAP WIDTH","承台宽度","承台宽"],
    thickness:["PILE CAP THICKNESS","承台厚度"],
  },
} as const;
export const cadPileAttributeTerms={
  profile:["PILE PROFILE","PILE SECTION PROFILE","桩身截面形式","桩截面类型"],
  shape:["PILE SECTION SHAPE","桩截面形状"],
  construction:["PILE SECTION CONSTRUCTION","桩截面构造"],
  centerlineLength:["PILE AXIAL LENGTH","PILE LENGTH","桩长","桩身长度"],
  width:["PILE SECTION WIDTH","PILE WIDTH","桩截面宽度","桩宽"],
  sectionDepth:["PILE SECTION DEPTH","PILE DEPTH OF SECTION","桩截面进深","桩截面深度"],
  diameter:["PILE DIAMETER","桩径","桩身直径"],
  outerDiameter:["PILE OUTER DIAMETER","桩外径"],
  innerDiameter:["PILE INNER DIAMETER","桩内径"],
} as const;

export const cadHvacRefrigerantAndDrainTerms={
  refrigerant:["REFRIGERANT PIPE","REFRIGERANT PIPING","REFRIGERATION PIPE","REFRIGERATION PIPING","DX REFRIGERANT LINE","冷媒管","制冷剂管"],
  liquid:["REFRIGERANT LIQUID LINE","REF LIQUID LINE","REF LIQUID PIPE","REF LIQ LINE","DX LIQUID LINE","冷媒液管","制冷剂液管"],
  gas:["REFRIGERANT GAS LINE","REFRIGERANT VAPOR LINE","REFRIGERANT VAPOUR LINE","REF VAPOR LINE","REF VAPOUR LINE","冷媒气管","制冷剂气管"],
  suction:["REFRIGERANT SUCTION LINE","REF SUCTION LINE","DX SUCTION LINE","冷媒吸气管","制冷剂吸气管"],
  hot_gas:["REFRIGERANT HOT GAS LINE","REFRIGERANT DISCHARGE LINE","REF DISCHARGE LINE","DX DISCHARGE LINE","冷媒热气管","制冷剂排气管"],
  condensate:["CONDENSATE DRAIN","CONDENSATE DRAIN PIPE","CONDENSATE DRAIN LINE","AC DRAIN LINE","AC DRAIN PIPE",
    "AIR CONDITIONING DRAIN LINE","FCU CONDENSATE DRAIN","冷凝水管","冷凝排水管","空调冷凝水管"],
} as const;

export const cadHydronicSystems=[
  {roles:["chilled_water","chilled_water_supply","chilled_water_return"],
    codes:["CHW","CHWS","CHWR"],english:["CHILLED","WATER"],chineseName:"冷冻水",chinese:/冷冻水/u},
  {roles:["heating_water","heating_water_supply","heating_water_return"],
    codes:["HHW","HHWS","HHWR"],english:["HEATING","HOT","WATER"],chineseName:"采暖热水",chinese:/采暖热水|供暖热水/u},
  {roles:["condenser_water","condenser_water_supply","condenser_water_return"],
    codes:["CDW","CDWS","CDWR"],english:["CONDENSER","WATER"],chineseName:"冷却水",chinese:/冷却水/u},
] as const;
export type CadHydronicRole=typeof cadHydronicSystems[number]["roles"][number];

export const cadHydronicPipeSpecificationTerms=Object.fromEntries(cadHydronicSystems.flatMap(({roles,codes,english,chineseName})=>{
  const name=english.join(" ");
  return [
    [roles[0],[codes[0],`${name} PIPE`,`${chineseName}管`]],
    [roles[1],[codes[1],`${name} SUPPLY`,`${name} SUPPLY PIPE`,`${chineseName}供水管`]],
    [roles[2],[codes[2],`${name} RETURN`,`${name} RETURN PIPE`,`${chineseName}回水管`]],
  ] as const;
})) as Record<CadHydronicRole,readonly string[]>;

export function foldCadSourceTerm(label:string){
  return label.normalize("NFKC").trim().replace(/[^\S\r\n]+/gu," ").toUpperCase();
}

// Identifier separators are equivalent inside controlled names and tags.
// Apply this only to semantic keys, never to marks, dimensions, or evidence.
export function foldCadSourceIdentifier(label:string){
  return foldCadSourceTerm(label).replace(/[_.-]+/gu," ").replace(/ +/gu," ").trim();
}

const bilingualIdentifier = /^([A-Z][A-Z0-9.-]*(?: [A-Z0-9.&-]+)*)(?: *\/ *| *)([\p{Script=Han}]+)$|^([\p{Script=Han}]+)(?: *\/ *| *)([A-Z][A-Z0-9.-]*(?: [A-Z0-9.&-]+)*)$/u;

// Only split complete, folded identifiers. Both sides still need context-specific aliases.
export function bilingualCadSourceIdentifierParts(key:string):readonly string[]{
  const separated=/^([^/()\r\n]+?)(?:\/|\r?\n)([^/()\r\n]+)$/u.exec(key)
    ?? /^([^()]+?) *\(([^()]+)\)$/u.exec(key);
  if(separated){
    const first=separated[1]!.trim(),second=separated[2]!.trim();
    const han=/\p{Script=Han}/u;
    if(first&&second&&han.test(first)!==han.test(second))return [first,second];
  }
  const match=bilingualIdentifier.exec(key);
  return match?[match[1]??match[3]!,match[2]??match[4]!]:[];
}

export function readCadSourceIdentifierConcept<Concept>(index:ReadonlyMap<string,Concept>,key:string):Concept|undefined{
  const exact=index.get(key);
  if(exact!==undefined)return exact;
  const [first,second]=bilingualCadSourceIdentifierParts(key);
  if(first===undefined||second===undefined)return;
  const concept=index.get(first);
  if(concept!==undefined&&concept===index.get(second))return concept;
}

export function indexCadSourceTerms<Concept extends string>(
  terms:Readonly<Record<Concept,readonly string[]>>,fold=foldCadSourceTerm,
):ReadonlyMap<string,Concept>{
  const index=new Map<string,Concept>();
  for(const concept of Object.keys(terms) as Concept[]){
    for(const label of terms[concept]){
      const key=fold(label),previous=index.get(key);
      if(previous!==undefined&&previous!==concept)throw Error(`Ambiguous CAD source term: ${key}`);
      index.set(key,concept);
    }
  }
  return index;
}
