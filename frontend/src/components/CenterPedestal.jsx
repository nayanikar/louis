import { useState } from 'react';
import '../index.css';

const CenterPedestal = ({ suspects = [] }) => {
    const [activeIndex, setActiveIndex] = useState(0);

    if (!suspects.length) return null;

    const nextSuspect = () => setActiveIndex((i) => (i + 1) % suspects.length);
    const prevSuspect = () => setActiveIndex((i) => (i - 1 + suspects.length) % suspects.length);

    return (
        <div className="pedestal-container glass-panel">
            <div className="spotlight"></div>
            
            <div className="carousel">
                <button className="carousel-nav prev" onClick={prevSuspect}>&lt;</button>
                
                <div className="suspect-stage">
                    {suspects.map((suspect, index) => {
                        let position = "hidden";
                        if (index === activeIndex) position = "active";
                        else if (index === (activeIndex - 1 + suspects.length) % suspects.length) position = "prev";
                        else if (index === (activeIndex + 1) % suspects.length) position = "next";

                        return (
                            <div key={suspect.id || index} className={`suspect-card ${position}`}>
                                <div className="suspect-image-wrapper">
                                    {suspect.image_url ? 
                                        <img src={suspect.image_url} alt={suspect.name} onError={(e) => { e.target.style.display='none'; e.target.nextSibling.style.display='block'; }} style={{width: '100%', height:'100%', objectFit: 'cover'}}/>
                                        : null
                                    }
                                    <div className="fallback-avatar" style={{display: suspect.image_url ? 'none' : 'block'}}>👤</div>
                                </div>
                                <div className="suspect-info">
                                    <h2 className="suspect-name">{suspect.name}</h2>
                                    <div className="suspect-traits" style={{
                                        display: 'flex', 
                                        justifyContent: 'center', 
                                        gap: '15px', 
                                        color: 'var(--accent-gold)', 
                                        fontSize: '0.9rem',
                                        marginBottom: '15px',
                                        fontFamily: 'monospace',
                                        letterSpacing: '1px'
                                    }}>
                                        {suspect.traits?.map((trait, idx) => (
                                            <span key={idx}>{trait}</span>
                                        ))}
                                    </div>
                                    <p className="suspect-description">{suspect.description}</p>
                                </div>
                            </div>
                        );
                    })}
                </div>

                <button className="carousel-nav next" onClick={nextSuspect}>&gt;</button>
            </div>
            
            <div className="pedestal-base"></div>
        </div>
    );
};

export default CenterPedestal;
