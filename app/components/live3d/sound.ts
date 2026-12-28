// 효과음. 음원 파일 없이 WebAudio로 만든다: 타구음, 포구음, 관중 소리
export class LiveSound{
  private ctx?:AudioContext;private master?:GainNode;private crowd?:GainNode;private noise?:AudioBuffer;
  constructor(public muted:boolean){}
  /** 브라우저 정책상 사용자가 누른 뒤에만 소리를 켤 수 있다 */
  start(){
    if(this.ctx){void this.ctx.resume();return;}
    try{
      const ctx=new AudioContext();this.ctx=ctx;this.master=ctx.createGain();this.master.gain.value=this.muted?0:.55;this.master.connect(ctx.destination);
      const n=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate),d=n.getChannelData(0);let b=0;for(let i=0;i<d.length;i++){b=.96*b+.04*(Math.random()*2-1);d[i]=b*3.2;}this.noise=n;
      const src=ctx.createBufferSource(),band=ctx.createBiquadFilter();src.buffer=n;src.loop=true;band.type="bandpass";band.frequency.value=620;band.Q.value=.45;this.crowd=ctx.createGain();this.crowd.gain.value=.1;src.connect(band).connect(this.crowd).connect(this.master);src.start();
    }catch{/* 소리를 못 켜도 경기는 진행한다 */}
  }
  setMuted(m:boolean){this.muted=m;if(this.master&&this.ctx)this.master.gain.setTargetAtTime(m?0:.55,this.ctx.currentTime,.05);}
  private burst(freq:number,q:number,length:number,gain:number,type:BiquadFilterType="bandpass"){
    const {ctx,master,noise}=this;if(!ctx||!master||!noise)return;
    const s=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain(),t=ctx.currentTime;s.buffer=noise;f.type=type;f.frequency.value=freq;f.Q.value=q;g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.001,t+length);s.connect(f).connect(g).connect(master);s.start(t,Math.random()*2,length+.05);
  }
  private tone(from:number,to:number,length:number,gain:number){
    const {ctx,master}=this;if(!ctx||!master)return;const o=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime;o.type="triangle";o.frequency.setValueAtTime(from,t);o.frequency.exponentialRampToValueAtTime(to,t+length);g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.001,t+length);o.connect(g).connect(master);o.start(t);o.stop(t+length+.02);
  }
  bat(quality:number){this.burst(2600,1.1,.07+.05*quality,1.6+2*quality,"highpass");this.tone(1250+350*quality,520,.09,.5+.4*quality);}
  mitt(){this.burst(480,.8,.11,2.6,"lowpass");this.tone(210,90,.08,.5);}
  swing(power=false){if(power){this.burst(620,.7,.26,1.5);this.burst(1500,1.2,.14,.6);}else this.burst(900,.9,.16,.5);}
  /** 강한 스윙 준비·해제 */
  charge(on:boolean){this.tone(on?260:420,on?560:240,.13,.28);}
  /** 함성. level 0~1 */
  cheer(level:number,seconds:number){if(!this.crowd||!this.ctx)return;const g=this.crowd.gain,t=this.ctx.currentTime;g.cancelScheduledValues(t);g.setTargetAtTime(.1+.75*level,t,.16);g.setTargetAtTime(.1,t+seconds,.9);}
  dispose(){void this.ctx?.close().catch(()=>{});this.ctx=undefined;}
}
