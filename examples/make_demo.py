"""Developer helper: regenerate the synthetic raster-only two-column fixture."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

def main():
    img=Image.new("RGB",(1640,1980),"white")
    d=ImageDraw.Draw(img)
    def font(size,bold=False):
        return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans"+("-Bold" if bold else "")+".ttf",size)
    d.text((100,95),"River Field Notes",font=font(80,True),fill="black")
    d.line((100,210,1540,210),fill="black",width=4)
    for x, heading, lines in [
        (100,"Morning Survey",["The team arrived before sunrise.","They counted eight river birds.","A heron stood beside the bridge.","The water was calm and clear."]),
        (875,"Evening Survey",["The group returned at six.","They recorded five river birds.","A kingfisher crossed the river.","The wind was cooler at dusk."]),
    ]:
        d.text((x,350),heading,font=font(47,True),fill="black")
        for i,line in enumerate(lines):
            d.text((x,480+i*95),line,font=font(35),fill="black")
    img.save(Path(__file__).with_name("column-handout.pdf"),"PDF",resolution=150.0,title="River Field Notes")

if __name__=="__main__":main()
