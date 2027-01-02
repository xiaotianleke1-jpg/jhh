import assert from 'node:assert/strict'
// Functional ball names only. Both top views are indexed by package
// designator, not PCB rotation. TI SPRS717L pp. 15–17. Micron 4Gb
// DDR3L Rev Q p.17 and Rev R p.18 figure 7 (x16, not x4/x8).
export const zcz=`VSS VDD_MPU_MON RESERVED RTC_XTALOUT VSS_RTC RTC_XTALIN AIN3 AIN6 VREFN WARMRSTn TDO TCK MCASP0_ACLKX MCASP0_AHCLKX XDMA_EVENT_INTR0 SPI0_CS0 SPI0_SCLK VSS
DDR_A5 DDR_WEn DDR_BA2 RTC_KALDO_ENn RTC_PWRONRSTn AIN0 AIN2 AIN5 VREFP TRSTn TDI MCASP0_ACLKR MCASP0_FSX EMU1 PWRONRSTn SPI0_D1 SPI0_D0 EXTINTn
DDR_A9 DDR_A4 DDR_A3 DDR_BA0 EXT_WAKEUP PMIC_POWER_EN AIN1 AIN4 AIN7 CAP_VBB_MPU TMS MCASP0_AHCLKR MCASP0_FSR EMU0 SPI0_CS1 I2C0_SCL I2C0_SDA ECAP0_IN_PWM0_OUT
DDR_CKn DDR_CK DDR_A15 DDR_A8 DDR_A6 CAP_VDD_RTC VDDS_RTC VDDA_ADC CAP_VDD_SRAM_CORE VDDS_SRAM_MPU_BB CAP_VDD_SRAM_MPU MCASP0_AXR0 MCASP0_AXR1 XDMA_EVENT_INTR1 UART1_TXD UART1_RXD UART1_RTSn UART1_CTSn
DDR_BA1 DDR_A7 DDR_A12 DDR_A2 VDDS_DDR VDDS VDDS_PLL_DDR VSSA_ADC VDDS_SRAM_CORE_BG VDDSHV6 VDDSHV6 VDDSHV6 VDDSHV6 VDDS UART0_RXD UART0_TXD UART0_RTSn UART0_CTSn
DDR_CASn DDR_A11 DDR_A0 DDR_A10 VDDS_DDR VDD_CORE VDD_CORE VSS VDDS VDD_MPU VDD_MPU VDD_MPU VDD_MPU VDDSHV6 USB1_DRVVBUS USB0_DRVVBUS MMC0_DAT3 MMC0_DAT2
DDR_ODT DDR_RESETn DDR_CKE DDR_RASn VDDS_DDR VDD_CORE VDD_CORE VSS VSS VDD_CORE VSS VSS VDD_MPU VDDSHV6 MMC0_DAT1 MMC0_DAT0 MMC0_CLK MMC0_CMD
DDR_A1 DDR_CSn0 DDR_A13 DDR_A14 VDDS_DDR VSS VSS VSS VSS VSS VDD_CORE VSS VDD_MPU VDDSHV4 VDDS_PLL_MPU MII1_COL MII1_CRS RMII1_REF_CLK
DDR_D8 DDR_DQM1 DDR_VTP DDR_VREF VDDS_DDR VSS VSS VSS VSS VSS VSS VDD_CORE VDD_MPU VDDSHV4 MII1_RX_ER MII1_TX_EN MII1_RX_DV MII1_TXD3
DDR_D9 DDR_D10 DDR_D11 DDR_D12 VDDS_DDR VDD_CORE VSS VDD_CORE VSS VSS VSS VDD_CORE VDDS VDDSHV5 MII1_TXD2 MII1_TXD1 MII1_TXD0 MII1_TX_CLK
DDR_DQS1 DDR_DQSn1 DDR_D13 DDR_D14 VDDS_DDR VDD_CORE VDD_CORE VDD_CORE VDD_CORE VSS VSS VSS VSS VDDSHV5 MII1_RXD1 MII1_RXD2 MII1_RXD3 MII1_RX_CLK
DDR_D15 DDR_DQM0 DDR_D0 DDR_D1 VPP VSS VSS VSS VSS VSS VDD_CORE VSS VDD_CORE VSSA_USB USB0_CE MII1_RXD0 MDIO MDC
DDR_D2 DDR_D3 DDR_D4 DDR_D5 VDDSHV6 VDDS VSS VDD_CORE VDD_CORE VSS VSS VDD_CORE VDD_CORE VSSA_USB VDDA3P3V_USB0 VDDA1P8V_USB0 USB0_DP USB0_DM
DDR_DQS0 DDR_DQSn0 DDR_D6 DDR_D7 VDDSHV6 VDDSHV6 VDDSHV1 VDDSHV1 VDDS VDDSHV2 VDDSHV2 VDDSHV3 VDDSHV3 VDDS USB0_VBUS USB0_ID USB1_ID USB1_CE
LCD_DATA0 LCD_DATA1 LCD_DATA2 LCD_DATA3 LCD_HSYNC LCD_AC_BIAS_EN GPMC_ADVn_ALE GPMC_AD2 GPMC_AD6 VDDS_PLL_CORE_LCD VDDS_OSC GPMC_AD13 GPMC_A0 GPMC_A4 VDDA3P3V_USB1 VDDA1P8V_USB1 USB1_DP USB1_DM
LCD_DATA4 LCD_DATA5 LCD_DATA6 LCD_DATA7 LCD_DATA15 GPMC_BEn0_CLE GPMC_OEn_REn GPMC_AD3 GPMC_AD7 GPMC_AD9 GPMC_AD10 GPMC_AD12 GPMC_CSn3 GPMC_A3 GPMC_A7 GPMC_A10 GPMC_WAIT0 USB1_VBUS
LCD_DATA8 LCD_DATA9 LCD_DATA10 LCD_DATA11 LCD_VSYNC GPMC_WEn GPMC_AD0 GPMC_AD4 GPMC_CSn1 GPMC_AD8 XTALOUT GPMC_AD11 GPMC_AD15 GPMC_A2 GPMC_A6 GPMC_A9 GPMC_WPn GPMC_BEn1
VSS LCD_DATA12 LCD_DATA13 LCD_DATA14 LCD_PCLK GPMC_CSn0 GPMC_AD1 GPMC_AD5 GPMC_CSn2 XTALIN VSS_OSC GPMC_CLK GPMC_AD14 GPMC_A1 GPMC_A5 GPMC_A8 GPMC_A11 VSS`
export const tw=`VDDQ DQ13 DQ15 DQ12 VDDQ VSS
VSSQ VDD VSS UDQS# DQ14 VSSQ
VDDQ DQ11 DQ9 UDQS DQ10 VDDQ
VSSQ VDDQ UDM DQ8 VSSQ VDD
VSS VSSQ DQ0 LDM VSSQ VDDQ
VDDQ DQ2 LDQS DQ1 DQ3 VSSQ
VSSQ DQ6 LDQS# VDD VSS VSSQ
VREFDQ VDDQ DQ4 DQ7 DQ5 VDDQ
NC VSS RAS# CK VSS NC
ODT VDD CAS# CK# VDD CKE
NC CS# WE# A10/AP ZQ NC
VSS BA0 BA2 NC VREFCA VSS
VDD A3 A0 A12/BC# BA1 VDD
VSS A5 A2 A1 A4 VSS
VDD A7 A9 A11 A6 VDD
VSS RESET# A13 A14 A8 VSS`

const special={UDM:'DQM1',LDM:'DQM0',UDQS:'DQS1','UDQS#':'DQSn1',LDQS:'DQS0','LDQS#':'DQSn0',
 'CK#':'CKn','CS#':'CSn0','RAS#':'RASn','CAS#':'CASn','WE#':'WEn','RESET#':'RESETn'}
function classify(ref,name){
 if(name==='NC')return ['nc','']
 if(name==='RESERVED'||name==='DDR_A15')return ['reserved','']
 if(['DDR_VREF','VREFDQ','VREFCA'].includes(name))return ['reference','DDR_VREF']
 if(name==='ZQ'||name==='DDR_VTP')return ['calibration',name==='ZQ'?'DRAM_ZQ':name]
 if(['VSS','VSSQ'].includes(name))return ['supply','GND']
 if(name==='VDDS_DDR'||ref==='U2'&&['VDD','VDDQ'].includes(name))return ['supply','VDDS_DDR']
 if(ref==='U2')return ['signal','DDR_'+(special[name]??name.split('/')[0].replace(/^DQ(\d+)$/,'D$1'))]
 if(name.startsWith('DDR_'))return ['signal',name]
 if(/^(VDD|VSS|CAP_|VPP|VREF)/.test(name))return ['power',null]
 if(/XTAL|RST|WAKEUP|RTC_|PMIC_/.test(name))return ['system',null]
 return ['io',null]
}
export function ballTable(){
 const result=[]
 for(const [ref,table,cols] of [['U1',zcz,Array.from({length:18},(_,i)=>i+1)],['U2',tw,[1,2,3,7,8,9]]]){
  for(const [r,row] of table.split('\n').entries()){
   const names=row.split(' ')
   assert.equal(names.length,cols.length)
   for(const [i,name] of names.entries()){
    const ball='ABCDEFGHJKLMNPRTUV'[r]+cols[i]
    const [kind,expected]=classify(ref,name)
    result.push({ref,ball,label:ref+'.'+ball,name,kind,expected})
   }
  }
 }
 assert.equal(new Set(result.map(t=>t.label)).size,420)
 return result
}

// Fixed D10 naming convention, no guesses about an arbitrary user's
// schematic or a different memory density. No positive sign-off.
export function checkBalls(board){
 const pins=board.features.filter(t=>t.kind==='PAD'&&/^U[12]\./.test(t.label))
 const byLabel=new Map(pins.map(t=>[t.label,t]))
 assert.ok(pins.length===420&&byLabel.size===420,'需要 U1 ZCZ 和 U2 TW 共 420 个唯一球位')
 const rows=ballTable().map(t=>{
  const pad=byLabel.get(t.label)
  assert.ok(pad&&pad.mapped&&pad.layer===1&&typeof pad.net==='string','球位缺失或封装不符 '+t.label)
  const actual=pad.net
  let state
  if(t.expected===null)state=actual?'manual':'open'
  else if(!t.expected)state=actual?'conflict':t.kind
  else if(!actual)state='missing'
  else state=actual===t.expected?'matched':'conflict'
  return {...t,actual,state,xy:pad.center}
 })
 const count=key=>Object.fromEntries(Object.entries(Object.groupBy(rows,t=>t[key])).map(([k,v])=>[k,v.length]))
 return {status:'HOLD',unassigned:rows.filter(t=>!t.actual).length,states:count('state'),kinds:count('kind'),rows}
}
